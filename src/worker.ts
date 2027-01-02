import { BOOKING_HOST } from './booking';
import { getLessons, sortLessons } from './coaching';
import { buildDay, buildDays, buildVenue, type Deps } from './data';
import { selectSlots } from './filter';
import { parseHit, recordHit } from './hits';
import { googleUrl, ics, lessonGoogleUrl, lessonIcs, outlookUrl } from './ics';
import { daySection, staleBanner } from './render/list';
import { aboutPage, homePage, notFoundPage, resultsArea, sourcesPage, venuesIndexPage } from './render/pages';
import { lessonRun, londonClock, parseLessonView } from './lessons';
import { lessonsPage, lessonsResults, type LessonsResult } from './render/lessons';
import { exhibitionRow, onThatDay, openRow } from './render/open';
import { CRON_SOURCES, dailyAges, otherLessons, providerDays, providersOf, refreshDaily } from './providers';
import { alertBlocked, slack } from './slack';
import { llmsTxt, robotsTxt, sitemapXml } from './seo';
import { londonDate } from './time';
import { MAIN_VENUES, venueById, venueBySlug } from './venues';
import { fetchPlan, matchSlot, parseView, serverDayCount, WHATS, type View } from './view';
import type { DailyRun, Env } from './types';

/** What one request (or cron run) works with. Its background work is tracked, so the alerts can go last. */
export const makeDeps = (env?: Env, ctx?: ExecutionContext): Deps & { alerts: (country?: unknown) => Promise<void> } => {
  const jobs: Promise<unknown>[] = [], blocked = new Set<string>(), spent = { n: 1 }, booking: Deps['booking'] = {}; // 1: the page's database read, if any
  return {
    fetch: (i, init) => fetch(i, init),
    cache: caches.default,
    now: () => new Date(),
    venueIds: MAIN_VENUES.map((v) => v.postId), // golf courses are fetched as their own day, only when golf is picked
    db: env?.DB,
    waitUntil: ctx && ((p) => { jobs.push(p); ctx.waitUntil(p); }),
    blocked, spent, booking,
    // the booking site refuses everyone outside the UK: not news
    alerts: async (country) => {
      await Promise.allSettled(jobs);
      const uk = !country || country === 'GB';
      if (env) await alertBlocked(env, [...blocked].filter((h) => h !== BOOKING_HOST || uk), 50 - spent.n, uk && booking.fault ? { host: BOOKING_HOST, why: booking.fault } : undefined);
    },
  };
};

/** Edinburgh Leisure's coaching classes plus the other courses (ski, snowboard, pickleball, from the daily copies). */
async function allLessons(deps: Deps): Promise<LessonsResult> {
  const [el, others] = await Promise.all([getLessons(deps), otherLessons(deps)]);
  if (!others.length) return el;
  return { fetchedAt: el?.fetchedAt ?? '', stale: el?.stale ?? true, lessons: sortLessons([...(el?.lessons ?? []), ...others]) };
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': status === 200 ? 'public, max-age=60' : 'no-store' } });
const frag = (body: string) => {
  const res = html(body);
  res.headers.set('x-robots-tag', 'noindex');
  return res;
};
const text = (body: string, type: string) =>
  new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'public, max-age=3600' } });
const data = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-robots-tag': 'noindex' } });

/** Dates we serve: today .. today + 7 (their API's 8-day horizon). */
function inHorizon(date: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const real = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== date) return false; // e.g. 2026-12-32
  const today = londonDate(now);
  const last = new Date(today + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 7);
  return date >= today && date <= last.toISOString().slice(0, 10);
}

/** The days the server renders itself (the rest are fetched by the browser, one request per day). */
const serverDays = (v: View, deps: Deps) => buildDays(v.days.slice(0, serverDayCount(v)), deps, fetchPlan(v));

// The body as text, or null past `max` bytes. Reads in chunks and stops, so a huge or endless stream costs nothing.
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > max) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const dec = new TextDecoder();
  let out = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + dec.decode();
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    out += dec.decode(value, { stream: true });
  }
}

// Cloudflare Web Analytics (cookie-free). Only on full pages, and only with a well-formed token.
async function withBeacon(res: Response, token: string | undefined, pathname: string): Promise<Response> {
  if (!token || !/^[a-f0-9]{32}$/i.test(token) || pathname.startsWith('/_') || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const script = `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}"}'></script>`;
  return new Response((await res.text()).replace('</body>', `${script}</body>`), res);
}

export default {
  // Daily, 05:00 and 05:30 UTC (wrangler.jsonc): other providers' slow-changing data into D1, split by CRON_SOURCES.
  // Locally: wrangler dev --test-scheduled, then /__scheduled?cron=0+5+*+*+* and ?cron=30+5+*+*+*.
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const deps = makeDeps(env, ctx);
    ctx.waitUntil(runDaily(event.cron, env, deps).then(async (r) => {
      console.log('elfe: daily refresh', event.cron, JSON.stringify(r));
      const failed = Object.keys(r).filter((k) => r[k] === 'failed');
      if (failed.length) await slack(env.SLACK_WEBHOOK_URL, `:warning: elfe daily refresh failed: ${failed.join(', ')} (cron \`${event.cron}\`). The site keeps the last good copy; it shows "may be out of date" after 48 h.`);
      await deps.alerts();
    }));
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    // Visitors and Google on http:// get the https:// page, so search sees one copy of each page. Not local dev (http://localhost).
    if (url.protocol === 'http:' && /(^|\.)elfe\.cc$/.test(url.hostname)) {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    const deps = makeDeps(env, ctx);
    const res = await route(req, env, ctx, deps);
    ctx.waitUntil(deps.alerts(req.cf?.country));
    if (!/^\/(_|cal\/)/.test(pathname)) return withBeacon(res, env.CF_BEACON_TOKEN, pathname);
    const out = new Response(res.body, res); // machine endpoints: never in search results, whatever they answer
    out.headers.set('x-robots-tag', 'noindex');
    return out;
  },
};

/** The daily refresh, near London through elfe-daily (src/daily.ts); from wherever this cron runs if that can't be reached (or isn't running, locally). */
async function runDaily(cron: string, env: Env, deps: Deps): Promise<DailyRun['result']> {
  try {
    const res = await env.DAILY?.fetch(`https://elfe-daily/?cron=${encodeURIComponent(cron)}`);
    if (res?.ok) {
      const { result, blocked } = await res.json<DailyRun>();
      for (const host of blocked) deps.blocked?.add(host);
      console.log('elfe: daily refresh ran at', res.headers.get('cf-placement'));
      return result;
    }
    if (res) console.warn(`elfe: elfe-daily answered ${res.status}; refreshing from here`);
  } catch (e) {
    console.warn('elfe: elfe-daily failed; refreshing from here', e);
  }
  return refreshDaily(deps, CRON_SOURCES[cron]);
}

async function route(req: Request, env: Env, ctx: ExecutionContext, deps: Deps): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname === 'www.elfe.cc') return Response.redirect(`https://elfe.cc${url.pathname}${url.search}`, 301); // one canonical host
    const { pathname, searchParams } = url;
    const now = deps.now();

    if (pathname === '/_hit') {
      if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
      if (req.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
      const body = await readCapped(req, 1000);
      const hit = body === null ? null : parseHit(body);
      if (!hit) return new Response(null, { status: 400 });
      if (env.DB) ctx.waitUntil(recordHit(env.DB, hit, londonDate(now)).catch(() => {})); // a lost count never breaks a click
      return new Response(null, { status: 204 });
    }

    let m = pathname.match(/^\/_data\/day\/([^/]+)$/);
    if (m) return inHorizon(m[1], now) ? data(await buildDay(m[1], deps)) : data({ error: 'not found' }, 404);
    m = pathname.match(/^\/_data\/venue\/(\d+)$/);
    if (m) return venueById(+m[1]) && !venueById(+m[1])!.provider ? data(await buildVenue(+m[1], deps)) : data({ error: 'not found' }, 404);

    // When each daily source was last refreshed: the smoke check alerts when one is over 48 h old (a cron that died silently).
    if (pathname === '/_data/daily') return env.DB ? data(await dailyAges(env.DB)) : data({ error: 'no database' }, 503);

    m = pathname.match(/^\/_frag\/day\/([^/]+)$/);
    if (m) {
      if (!inHorizon(m[1], now)) return html(notFoundPage(), 404);
      const v = parseView('/', searchParams, now)!;
      const [day] = await buildDays([m[1]], { ...deps, careful: req.headers.has('x-blocked') }, fetchPlan(v));
      const slots = selectSlots(day.slots, { now }).filter((s) => matchSlot(s, v));
      const open = onThatDay(openRow(day.date, v, now), exhibitionRow(day.exhibitions, v));
      const notice = staleBanner([day]); // a day that couldn't be fetched must not look like a day with nothing on
      const res = frag(slots.length || open || String(notice) ? String(daySection(day.date, slots, true, v.what.length ? v.what : [...WHATS], open, notice)) : '');
      if (deps.blocked?.size) res.headers.set('x-blocked', '1'); // app.js passes it on with the next day
      return res;
    }
    if (pathname === '/_frag/results') {
      const v = parseView('/', searchParams, now)!;
      return frag(String(resultsArea({ view: v, days: await serverDays(v, deps), now })));
    }

    if (pathname === '/_frag/lessons') {
      return frag(String(lessonsResults({ view: parseLessonView(searchParams, now), data: await allLessons(deps), now })));
    }

    // One coaching class for a calendar, repeating weekly to the end of its term: .ics file or Google's add-event page.
    m = pathname.match(/^\/cal\/lesson\/(\d+)(\.ics|\/google)$/);
    if (m) {
      const lesson = (await getLessons(deps))?.lessons.find((l) => l.id === +m![1]);
      const run = lesson && lessonRun(lesson, londonClock(now));
      if (!lesson || !run) return html(notFoundPage(), 404);
      const venue = lesson.venueSlug ? venueBySlug(lesson.venueSlug) : undefined;
      if (m[2] === '/google') return Response.redirect(lessonGoogleUrl(lesson, run, venue), 302);
      return new Response(lessonIcs(lesson, run, venue, now), { headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `inline; filename="elfe-lesson-${lesson.id}.ics"`,
        'cache-control': 'public, max-age=300',
        'x-robots-tag': 'noindex',
      } });
    }

    // One session for a calendar: .ics file (Apple, Windows apps), or a redirect to Google / Outlook's add-event page.
    m = pathname.match(/^\/cal\/([^/]+)\/(\d+)\/([\w-]+)(\.ics|\/google|\/outlook|\/office)$/);
    if (m) {
      const venue = venueById(+m[2]);
      // Edinburgh Leisure's ids are numbers; another id at its venue is a provider's (AquaDash, EICA Ratho climbing)
      const owners = venue && (venue.provider || !/^\d+$/.test(m[3])) ? providersOf(venue) : []; // ask only its providers: Eden Rock costs nothing, Oriam up to its cost
      if (!venue || !inHorizon(m[1], now) || (venue.provider && !owners.length)) return html(notFoundPage(), 404);
      const slots = owners.length ? (await providerDays([m[1]], deps, owners)).get(m[1])!.slots : (await buildDay(m[1], deps, venue.postId)).slots;
      const slot = slots.find((s) => s.id === m![3] && s.venueId === venue.postId);
      if (!slot || slot.closed || (slot.ask && !slot.cal)) return html(notFoundPage(), 404); // no calendar button on these: nothing to look up
      if (m[4] === '/google') return Response.redirect(googleUrl(slot, venue), 302);
      if (m[4] === '/outlook') return Response.redirect(outlookUrl(slot, venue, 'personal'), 302);
      if (m[4] === '/office') return Response.redirect(outlookUrl(slot, venue, 'work'), 302);
      return new Response(ics(slot, venue, now), { headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `inline; filename="elfe-${m[3]}.ics"`,
        'cache-control': 'public, max-age=300',
        'x-robots-tag': 'noindex',
      } });
    }

    if (pathname === '/robots.txt') return text(robotsTxt(), 'text/plain');
    if (pathname === '/sitemap.xml') return text(sitemapXml(now), 'application/xml');
    if (pathname === '/llms.txt') return text(llmsTxt(), 'text/plain');
    if (pathname === '/find') return Response.redirect('https://elfe.cc/' + url.search, 301);
    if (pathname === '/today/swim') return Response.redirect('https://elfe.cc/' + url.search, 301);
    if (pathname === '/venues') return html(venuesIndexPage());
    if (pathname === '/about') return html(aboutPage());
    if (pathname === '/sources') return html(sourcesPage());
    if (pathname === '/lessons') return html(lessonsPage({ view: parseLessonView(searchParams, now), data: await allLessons(deps), now, noindex: url.search !== '' }));
    const view = parseView(pathname, searchParams, now);
    const venue = pathname.startsWith('/venues/') ? venueBySlug(pathname.split('/')[2]) : undefined; // the page's own venue, even if ?venue= overrides the filter
    if (view) return html(homePage({ view, days: await serverDays(view, deps), now, path: pathname, noindex: url.search !== '', venue }));
    return html(notFoundPage(), 404);
}
