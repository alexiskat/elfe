import { buildDay, buildVenue, getWindowDays, type Deps } from './data';
import { isChip } from './filter';
import { findPage, notFoundPage, windowPage } from './render/pages';
import { daySection } from './render/list';
import { selectSlots } from './filter';
import { londonDate, windowDates } from './time';
import { venues, venueById, venueBySlug } from './venues';
import type { Chip, Env, WindowName } from './types';

export const makeDeps = (): Deps => ({
  fetch: (i, init) => fetch(i, init),
  cache: caches.default,
  now: () => new Date(),
  venueIds: venues.map((v) => v.postId),
});

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': status === 200 ? 'public, max-age=60' : 'no-store' } });

const isWindow = (s: string): s is WindowName => s === 'today' || s === 'tomorrow' || s === 'weekend';

/** "/" → today + swimming; "/today", "/tomorrow", "/weekend"; "/{window}/{chip}". "/today/swim" redirects to "/". */
function parseView(pathname: string): { window: WindowName; chip?: Chip } | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return { window: 'today', chip: 'swim' };
  if (parts.length === 1 && isWindow(parts[0])) return { window: parts[0] };
  if (parts.length === 2 && isWindow(parts[0]) && isChip(parts[1])) return { window: parts[0], chip: parts[1] };
  return null;
}
const data = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-robots-tag': 'noindex' } });

/** Dates we serve: today .. today + 7 (their API's 8-day horizon). */
function inHorizon(date: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = londonDate(now);
  const last = new Date(today + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 7);
  return date >= today && date <= last.toISOString().slice(0, 10);
}

export default {
  async fetch(req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    const deps = makeDeps();

    let m = pathname.match(/^\/_data\/day\/([^/]+)$/);
    if (m) return inHorizon(m[1], deps.now()) ? data(await buildDay(m[1], deps)) : data({ error: 'not found' }, 404);
    m = pathname.match(/^\/_frag\/day\/([^/]+)$/);
    if (m) {
      if (!inHorizon(m[1], deps.now())) return html(notFoundPage(), 404);
      const day = await buildDay(m[1], deps);
      const res = html(String(daySection(day.date, selectSlots(day.slots, { now: deps.now() }), true)));
      res.headers.set('x-robots-tag', 'noindex');
      return res;
    }
    if (pathname === '/find') return html(findPage({ now: deps.now(), query: new URL(req.url).searchParams }));
    m = pathname.match(/^\/_data\/venue\/(\d+)$/);
    if (m) return venueById(+m[1]) ? data(await buildVenue(+m[1], deps)) : data({ error: 'not found' }, 404);

    if (pathname === '/today/swim') return Response.redirect('https://elfe.cc/' + url.search, 301);
    const view = parseView(pathname);
    if (view) {
      const now = deps.now();
      const venue = venueBySlug(url.searchParams.get('venue') ?? ''); // unknown slug → all venues
      const days = await getWindowDays(windowDates(view.window, now), deps, venue?.postId);
      return html(windowPage({ ...view, venue, days, now }));
    }
    return html(notFoundPage(), 404);
  },
};
