import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from '../src/worker';
import type { Env } from '../src/types';
import dateFixture from './fixtures/date-rcp.json';

const env = {} as Env;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const get = (path: string) => worker.fetch(new Request('https://elfe.cc' + path), env, ctx);

beforeEach(() => {
  const store = new Map<string, Response>();
  vi.stubGlobal('caches', { default: {
    match: async (k: string) => store.get(String(k))?.clone(),
    put: async (k: string, r: Response) => { store.set(String(k), r.clone()); },
  } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(dateFixture))));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('GET / returns 200 html', async () => {
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
});

it('GET /_data/day/{date} returns day JSON, noindex', async () => {
  const res = await get('/_data/day/2026-12-17');
  expect(res.status).toBe(200);
  expect(res.headers.get('x-robots-tag')).toBe('noindex');
  const day = await res.json() as { date: string; slots: unknown[] };
  expect(day.date).toBe('2026-12-17');
  expect(day.slots.length).toBeGreaterThan(0);
});

it('rejects malformed or out-of-range dates', async () => {
  expect((await get('/_data/day/2026-12-1')).status).toBe(404);
  expect((await get('/_data/day/2026-12-15')).status).toBe(404); // yesterday
  expect((await get('/_data/day/2026-12-24')).status).toBe(404); // today + 8
  expect((await get('/_data/day/2026-12-23')).status).toBe(200); // today + 7
});

it('GET /_data/venue/{postId} for a known venue only', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ table: [dateFixture] }))));
  expect((await get('/_data/venue/3272')).status).toBe(200);
  expect((await get('/_data/venue/1')).status).toBe(404);
});

it('GET / renders the swim page', async () => {
  const res = await get('/');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('public, max-age=60');
  expect(await res.text()).toMatch(/<h1[^>]*>Swimming today<\/h1>/);
});

it('GET /weekend and /tomorrow/fitness render', async () => {
  expect(await (await get('/weekend')).text()).toContain('this weekend</h1>');
  expect(await (await get('/tomorrow/fitness')).text()).toContain('Fitness classes tomorrow</h1>');
});

it('unknown chip or path is a 404 page', async () => {
  const res = await get('/today/tennis');
  expect(res.status).toBe(404);
  expect(await res.text()).toContain('Not found');
  expect((await get('/nope')).status).toBe(404);
});

it('/ is today + swimming; /today is everything today', async () => {
  expect(await (await get('/')).text()).toMatch(/<h1[^>]*>Swimming today/);
  expect(await (await get('/today')).text()).toMatch(/<h1[^>]*>What&#39;s on today/);
});

it('/today/swim redirects to / and keeps the venue', async () => {
  const res = await get('/today/swim?venue=royal-commonwealth-pool');
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toBe('https://elfe.cc/?venue=royal-commonwealth-pool');
});

it('a venue page fetches only that venue', async () => {
  const f = vi.mocked(fetch);
  f.mockClear();
  const res = await get('/tomorrow?venue=royal-commonwealth-pool');
  expect(res.status).toBe(200);
  const [el, roller] = [false, true].map((r) => f.mock.calls.map((c) => String(c[0])).filter((u) => !u.includes('gladstonego') && u.includes('roller.app') === r));
  expect(el).toHaveLength(1);
  expect(el[0]).toContain('post_id=3272');
  expect(roller).toHaveLength(1); // AquaDash is at this venue
});

it('an unknown venue is ignored', async () => {
  expect(await (await get('/tomorrow?venue=atlantis')).text()).toMatch(/<h1[^>]*>What&#39;s on tomorrow<\/h1>/);
});

it('/find redirects to / with the same filters', async () => {
  const res = await get('/find?days=mon&what=gym');
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toBe('https://elfe.cc/?days=mon&what=gym');
});

it('GET /_frag/results swaps in the results area only', async () => {
  const res = await get('/_frag/results?what=all&from=6');
  expect(res.status).toBe(200);
  expect(res.headers.get('x-robots-tag')).toBe('noindex');
  const body = await res.text();
  expect(body).toMatch(/^<div id="results-area">/);
  expect(body).not.toContain('<html');
  expect(body).toContain('data-query="what=all&amp;from=6"');
});

it('GET /_frag/day/{date} is filtered on the server', async () => {
  const swim = await (await get('/_frag/day/2026-12-16?what=swim')).text();
  const all = await (await get('/_frag/day/2026-12-16?what=all')).text();
  const n = (s: string) => s.split('<li class="card"').length - 1;
  expect(n(swim)).toBeGreaterThan(0);
  expect(n(all)).toBeGreaterThan(n(swim));
  expect(swim).toMatch(/^<section class="day" data-date="2026-12-16">/);
  expect(await (await get('/_frag/day/2026-12-16?what=gym&from=23&to=23')).text()).toBe('');
  expect((await get('/_frag/day/2026-12-30')).status).toBe(404);
});

it('a later day that couldn\'t be fetched says so, instead of looking like a day with nothing on', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
  const down = await (await get('/_frag/day/2026-12-17?what=gym')).text();
  expect(down).toContain('data-date="2026-12-17"');
  expect(down).toContain("Couldn't reach Edinburgh Leisure, so its times may be out of date.");
  expect(down).not.toContain('class="cards"');
  vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => (String(u).includes('post_id=3272') ? new Response('', { status: 403 }) : new Response(JSON.stringify(dateFixture)))));
  const one = await (await get('/_frag/day/2026-12-18?what=gym')).text();
  expect(one).toContain("Couldn't reach Royal Commonwealth Pool");
  expect(one).toContain('<li class="card"');
  warn.mockRestore();
});

describe('when Edinburgh Leisure blocks us (403)', () => {
  let asked: string[], up: boolean;
  const at = (min: number) => vi.setSystemTime(Date.parse('2026-12-16T12:00:00Z') + min * 60_000);
  const WEEK = '/?what=gym&days=mon,tue,wed,thu,fri,sat,sun';
  /** The page, then the days the browser loads, one after another. */
  const week = async () => {
    asked = [];
    const page = await (await get(WEEK)).text();
    let blocked = false; // as app.js does
    for (const m of page.matchAll(/data-src="([^"]+)"/g)) {
      const res = await worker.fetch(new Request('https://elfe.cc' + m[1].replace(/&amp;/g, '&'), blocked ? { headers: { 'x-blocked': '1' } } : {}), env, ctx);
      blocked ||= res.headers.has('x-blocked');
    }
    return asked.length;
  };
  beforeEach(() => {
    asked = []; up = false;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => {
      asked.push(String(u));
      await new Promise((r) => setTimeout(r)); // so a whole batch is under way before the first answer
      return up ? new Response(JSON.stringify(dateFixture)) : new Response('', { status: 403 });
    }));
  });
  afterEach(() => vi.restoreAllMocks());

  it('stops asking: a batch until the browser knows, then one request per day a minute', async () => {
    expect(await week()).toBeLessThanOrEqual(3 * 6 + 4); // was 119
    at(1.1);
    expect(await week()).toBeLessThanOrEqual(7);
    at(2.2);
    expect(await week()).toBeLessThanOrEqual(7);
  });

  it('shows the sessions to the first visitor a minute after it recovers', async () => {
    const down = await (await get('/today/gym')).text();
    expect(down).toMatch(/isn('|&#39;)t answering/);
    expect(down).not.toContain('Updated just now'); // nothing loaded, so no age
    up = true;
    at(1.1);
    const back = await (await get('/today/gym')).text();
    expect(back).toContain('<li class="card"');
    expect(back).toContain('Updated just now');
  });
});

it('a page with only another provider\'s sessions says how old those are', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let up = true;
  vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => (!up ? new Response('', { status: 503 })
    : new Response(JSON.stringify(String(u).includes('GetClassTimeTable') ? { Results: [] } : {}), { headers: { 'set-cookie': 'a=b' } }))));
  expect(await (await get('/today/snow')).text()).toContain('Updated just now');
  up = false;
  vi.setSystemTime(new Date('2026-12-16T15:05:00Z'));
  const page = await (await get('/today/snow')).text();
  expect(page).toContain("Couldn't reach Midlothian Snowsports Centre");
  expect(page).toContain('Updated 3 hours ago');
  vi.restoreAllMocks();
});

it('names each row\'s type only when several types are shown', async () => {
  const swim = await (await get('/_frag/day/2026-12-16?what=swim')).text();
  const both = await (await get('/_frag/day/2026-12-16?what=swim,gym')).text();
  expect(swim).not.toContain('data-kind');
  expect(both).toMatch(/data-kind="swim">[^]*class="kind kind--swim">.*Swim</);
  expect(both).toMatch(/data-kind="gym">[^]*class="kind kind--gym">.*Gym</);
});

it('GET /cal/{date}/{venue}/{id}.ics returns that session as a calendar file', async () => {
  const id = String(dateFixture.slots.find((s: any) => s.category?.some((c: any) => c.slug === 'pool'))!.id);
  const res = await get(`/cal/2026-12-16/3272/${id}.ics`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
  expect(await res.text()).toContain('BEGIN:VEVENT');
});

it('/cal/.../google, /outlook and /office redirect to that calendar with the event filled in', async () => {
  const id = String(dateFixture.slots.find((s: any) => s.category?.some((c: any) => c.slug === 'pool'))!.id);
  const expected = { google: 'https://calendar.google.com/calendar/render?', outlook: 'https://outlook.live.com/calendar/0/deeplink/compose?', office: 'https://outlook.office.com/calendar/0/deeplink/compose?' };
  for (const [kind, prefix] of Object.entries(expected)) {
    const res = await get(`/cal/2026-12-16/3272/${id}/${kind}`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')!.startsWith(prefix)).toBe(true);
  }
  expect((await get(`/cal/2026-12-16/3272/${id}/yahoo`)).status).toBe(404);
});

it('the .ics opens in place (Safari and iPhone go straight to Calendar)', async () => {
  const id = String(dateFixture.slots.find((s: any) => s.category?.some((c: any) => c.slug === 'pool'))!.id);
  expect((await get(`/cal/2026-12-16/3272/${id}.ics`)).headers.get('content-disposition')).toMatch(/^inline; filename="elfe-[\w-]+\.ics"$/);
});

it('/cal 404s for a closure: there is nothing to go to', async () => {
  const base = dateFixture.slots.find((s: any) => s.data_source === 'gladstone')!;
  const closure = { ...base, id: '999001', title: 'Pool Closed', activityGroupName: 'Pool Closed', activity_name: '', data_source: 'active_in_time',
    capacity: '-1', availability: '-1', slot_reference: null, venuePostId: '3272', start_time: '2026-12-16 15:00:00', end_time: '2026-12-16 18:00:00' };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...dateFixture, slots: [...dateFixture.slots, closure] }))));
  for (const end of ['.ics', '/google', '/outlook', '/office']) expect((await get(`/cal/2026-12-16/3272/999001${end}`)).status).toBe(404);
  const open = String(dateFixture.slots.find((s: any) => s.category?.some((c: any) => c.slug === 'pool'))!.id);
  expect((await get(`/cal/2026-12-16/3272/${open}.ics`)).status).toBe(200); // the same day's sessions still work
});

it('/cal 404s for unknown sessions, venues or bad input', async () => {
  expect((await get('/cal/2026-12-16/3272/nope.ics')).status).toBe(404);
  expect((await get('/cal/2026-12-16/1/123.ics')).status).toBe(404);
  expect((await get('/cal/2026-12-30/3272/123.ics')).status).toBe(404);
  expect((await get('/cal/2026-12-16/3272/1%3Cx.ics')).status).toBe(404);
});

it('www.elfe.cc redirects to elfe.cc, keeping path and query', async () => {
  const res = await worker.fetch(new Request('https://www.elfe.cc/weekend?what=gym'), env, ctx);
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toBe('https://elfe.cc/weekend?what=gym');
});

it('GET /venues/{slug} renders that venue for the week: one call for today, one for the rest', async () => {
  const f = vi.mocked(fetch);
  f.mockClear();
  const res = await get('/venues/royal-commonwealth-pool');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('public, max-age=60');
  expect(await res.text()).toMatch(/<h1[^>]*>What&#39;s on this week at Royal Commonwealth Pool<\/h1>/);
  const el = f.mock.calls.filter((c) => !/roller\.app|gladstonego/.test(String(c[0])));
  expect(el.map((c) => String(c[0]).replace(/.*\/timetable\/(\w+).*/, '$1')).sort()).toEqual(['date', 'initial']);
  expect(f.mock.calls.length).toBe(10); // and AquaDash's, one a day, and the booking site's cookie (none here, so spaces aren't asked for)
  expect(el.every((c) => String(c[0]).includes('post_id=3272'))).toBe(true);
  expect((await get('/venues/royal-commonwealth-pool/swim')).status).toBe(200);
});

it('unknown venue or chip is a 404 page', async () => {
  expect((await get('/venues/nope')).status).toBe(404);
  expect((await get('/venues/royal-commonwealth-pool/tennis')).status).toBe(404);
});

it('GET /venues, /about and /sources render', async () => {
  const venues = await get('/venues');
  expect(venues.status).toBe(200);
  expect(await venues.text()).toMatch(/<h1[^>]*>Venues<\/h1>/);
  const about = await get('/about');
  expect(about.status).toBe(200);
  expect(await about.text()).toMatch(/<h1[^>]*>About elfe<\/h1>/);
  const sources = await get('/sources');
  expect(sources.status).toBe(200);
  expect(await sources.text()).toMatch(/<h1[^>]*>Where our times come from<\/h1>/);
});

it('impossible dates are 404s, not upstream calls (late in the month the string range lets them through)', async () => {
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  for (const d of ['2026-12-32', '2026-13-01', '2026-99-99', '2026-12-00']) {
    expect((await get(`/_data/day/${d}`)).status, d).toBe(404);
    expect((await get(`/_frag/day/${d}`)).status, d).toBe(404);
  }
  expect((await get('/_data/day/2027-01-02')).status).toBe(200);
  expect(vi.mocked(fetch).mock.calls.filter((c) => !String(c[0]).includes('gladstonego'))).toHaveLength(17);
});

describe('http', () => {
  it('sends elfe.cc on http:// to the same page on https://, query kept', async () => {
    for (const host of ['elfe.cc', 'www.elfe.cc']) {
      const res = await worker.fetch(new Request(`http://${host}/venues/dalry-swim-centre?days=mon`), env, ctx);
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(`https://${host}/venues/dalry-swim-centre?days=mon`);
    }
  });
  it('leaves local dev on http://localhost alone', async () => {
    const res = await worker.fetch(new Request('http://localhost:8787/about'), env, ctx);
    expect(res.status).toBe(200);
  });
});
