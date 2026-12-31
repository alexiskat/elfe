// Free plan: 50 subrequests per request, and Cache API match/put count towards the same quota as fetch.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from '../src/worker';
import { getLessons } from '../src/coaching';
import type { Deps } from '../src/data';
import coaching from './fixtures/coaching.json';
import type { Env } from '../src/types';

const LIMIT = 50;
let calls = 0;
const jobs: Promise<unknown>[] = [];
const ctx = { waitUntil(p: Promise<unknown>) { jobs.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;

beforeEach(() => {
  calls = 0;
  const store = new Map<string, Response>();
  vi.stubGlobal('caches', { default: {
    match: async (k: string) => { calls++; return store.get(String(k))?.clone(); },
    put: async (k: string, r: Response) => { calls++; store.set(String(k), r.clone()); },
  } });
  // Every timetable answer has a bookable session, so the live spaces are asked for too (src/booking.ts).
  const slots = [{ id: '1', title: 'Swim', venuePostId: '3272', activity_id: 'A1', capacity: '9', availability: '5', data_source: 'gladstone', start_time: '2026-12-16 13:00:00', end_time: '2026-12-16 14:00:00', category: [{ slug: 'pool' }] }];
  // Every answer sets a cookie and Oriam's activity list has a class, so the ski slope and Oriam each take their
  // longest path (cookie, then their data), as they do live.
  vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => {
    calls++;
    const body = String(u).includes('/search/activities/') ? [{ id: 'CL1', name: 'Yoga', description: '' }] : { date: '2026-12-16', slots, table: [{ date: '2026-12-16', slots }] };
    return new Response(JSON.stringify(body), { headers: { 'set-cookie': 'a=b; path=/' } });
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z')); // a Wednesday
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const cold = async (path: string) => {
  calls = 0;
  // D1 reads count too, to be safe: other providers' daily data is one read
  const DB = { prepare: () => ({ bind: () => ({ all: async () => { calls++; return { results: [] }; } }) }) } as unknown as D1Database;
  const res = await worker.fetch(new Request('https://elfe.cc' + path), { DB } as Env, ctx);
  expect(res.status, path).toBeLessThan(500);
  return calls;
};

const ALL_DAYS = 'days=mon,tue,wed,thu,fri,sat,sun';
it.each([
  '/', '/weekend', '/weekend/golf', '/tomorrow/golf', '/?what=swim,golf', '/?what=all',
  `/?${ALL_DAYS}&what=golf`, `/?${ALL_DAYS}&what=all`, `/?${ALL_DAYS}&what=swim,golf`,
  `/?${ALL_DAYS}&venue=royal-commonwealth-pool,leith-victoria-swim-centre,portobello-swim-centre`,
  `/?${ALL_DAYS}&what=swim,golf&venue=royal-commonwealth-pool,braid-hills-golf-course`,
  '/venues/royal-commonwealth-pool', '/_frag/day/2026-12-20?what=swim,gym,fitness,team,climb,snow,golf', '/venues/braid-hills-golf-course',
  '/_frag/day/2026-12-20?what=swim,golf', '/_frag/day/2026-12-20?what=all',
  '/lessons', `/lessons?sport=swimming,gymnastics,tennis&${ALL_DAYS}&spaces=1`, '/_frag/lessons?sport=tennis',
  '/today/climb', '/weekend/snow', `/?${ALL_DAYS}&what=climb,snow`, `/?${ALL_DAYS}&what=all&venue=alien-rock,midlothian-snowsports-centre,royal-commonwealth-pool`,
  '/venues/midlothian-snowsports-centre', '/venues/climbing-hangar-edinburgh', '/_frag/day/2026-12-20?what=climb,snow,swim,golf',
  '/lessons?sport=snowsports', `/?${ALL_DAYS}&what=climb,snow,golf`,
  '/today/fitness', `/?${ALL_DAYS}&what=fitness`, '/weekend/team', `/?${ALL_DAYS}&what=team,swim`, '/venues/goldenacre', '/venues/edinburgh-international-climbing-arena', `/?${ALL_DAYS}&what=fitness,swim,golf`, '/venues/oriam', '/_frag/day/2026-12-20?what=fitness,golf',
])('%s stays within the free-plan budget, cold and refreshing old copies in the background', async (path) => {
  expect(await cold(path)).toBeLessThanOrEqual(LIMIT);
  await Promise.all(jobs.splice(0));
  vi.setSystemTime(new Date('2026-12-16T12:11:00Z')); // every copy just past fresh: served, then refreshed by this same request
  await cold(path);
  await Promise.all(jobs.splice(0));
  expect(calls).toBeLessThanOrEqual(LIMIT);
});

it('one day with every activity stays under the limit, with some sources failing', async () => {
  expect(await cold('/_frag/day/2026-12-20?what=swim,gym,fitness,team,climb,snow,golf')).toBeLessThanOrEqual(LIMIT);
});

it.each(['/weekend/swim', '/venues/royal-commonwealth-pool', '/_frag/day/2026-12-20?what=swim,gym,fitness,team,climb,snow,golf', `/?${ALL_DAYS}&what=swim,golf`, '/lessons'])(
  'failing at any point (403, or 400 for the booking site\'s own alert), %s stays within the budget, Slack alerts included', async (path) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const real = globalThis.fetch;
    const DB = { prepare: () => ({ bind: () => ({ all: async () => { calls++; return { results: [] }; }, run: async () => { calls++; return { meta: { changes: 1 } }; } }) }) };
    for (const status of [403, 400]) for (const from of [0, 1, 5, 10, 16, 17, 20, 30, 33]) {
      const store = new Map<string, Response>();
      vi.stubGlobal('caches', { default: { match: async (k: string) => { calls++; return store.get(k)?.clone(); }, put: async (k: string, r: Response) => { calls++; store.set(k, r.clone()); } } });
      let asked = 0;
      vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL, i?: RequestInit) => {
        if (String(u).startsWith('https://hooks.')) { calls++; return new Response('ok'); }
        const n = asked++;
        await new Promise((r) => setTimeout(r)); // answers take a moment, so several are under way at the first 403
        const res = await real(u, i);
        return n >= from ? new Response('', { status }) : res;
      }));
      calls = 0;
      await worker.fetch(new Request('https://elfe.cc' + path), { DB, SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' } as unknown as Env, ctx);
      while (jobs.length) await Promise.all(jobs.splice(0));
      expect(calls, `${status} after ${from}`).toBeLessThanOrEqual(LIMIT);
    }
    warn.mockRestore();
  });

it('past the limit, a page loses some data but still loads', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { match, put } = (caches as unknown as { default: Cache }).default;
  const real = globalThis.fetch;
  const guard = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A) => { if (calls >= 15) throw new Error('Too many subrequests.'); return f(...a); };
  vi.stubGlobal('caches', { default: { match: guard(match), put: guard(put) } });
  vi.stubGlobal('fetch', guard(real));
  calls = 0;
  const res = await worker.fetch(new Request('https://elfe.cc/venues/royal-commonwealth-pool'), {} as Env, ctx); // needs 28
  expect(warn.mock.calls.some(([m]) => String(m).includes('Too many subrequests'))).toBe(true);
  warn.mockRestore();
  expect(res.status).toBe(200);
});

it('counts the ski slope and Oriam on their longest path, not stopped early', async () => {
  await cold('/?what=all');
  const urls = vi.mocked(globalThis.fetch).mock.calls.map(([u]) => String(u));
  expect(urls.some((u) => u.includes('/availability/V2/sessions'))).toBe(true); // Oriam: cookie, list, week
  expect(urls.filter((u) => u.includes('legendonlineservices'))).toHaveLength(2); // ski slope: cookie, timetable
});

describe('getLessons', () => {
  const deps = (): Deps => ({ fetch: globalThis.fetch, cache: (caches as unknown as { default: Cache }).default, now: () => new Date(), venueIds: [] });
  const upstream = (res: () => Response) => vi.stubGlobal('fetch', vi.fn(async () => { calls++; return res(); }));
  beforeEach(() => upstream(() => new Response(JSON.stringify(coaching))));

  it('costs at most 3 subrequests cold and 1 warm', async () => {
    expect((await getLessons(deps()))?.lessons.length).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(3);
    calls = 0;
    expect((await getLessons(deps()))?.stale).toBe(false);
    expect(calls).toBe(0); // held parsed in this isolate for the fresh 5 minutes
  });

  it('serves the cached copy, marked stale, when their system fails', async () => {
    const first = await getLessons(deps());
    vi.setSystemTime(new Date('2026-12-16T13:00:00Z')); // past the 5-minute freshness
    upstream(() => new Response('Service Unavailable', { status: 503 }));
    calls = 0;
    const again = await getLessons(deps());
    expect(again).toMatchObject({ stale: true, lessons: first!.lessons });
    expect(calls).toBe(4); // cache read, the failed fetch, a second look, the failure note
    calls = 0;
    const third = await getLessons(deps()); // within the minute: no new request to their system
    expect(third).toMatchObject({ stale: true, lessons: first!.lessons });
    expect(calls).toBe(1);
    vi.setSystemTime(new Date('2026-12-16T13:01:30Z')); // a minute and a half later: tries again
    calls = 0;
    await getLessons(deps());
    expect(calls).toBe(4);
  });

  it('remembers a failure for a minute even with nothing cached, then gives up null', async () => {
    upstream(() => new Response('Service Unavailable', { status: 503 }));
    expect(await getLessons(deps())).toBeNull();
    calls = 0;
    expect(await getLessons(deps())).toBeNull();
    expect(calls).toBe(1); // cache read only
  });

  it('an empty but valid list (a term break) is fresh data, not an outage', async () => {
    upstream(() => new Response(JSON.stringify({ ...coaching, classes: [] })));
    expect(await getLessons(deps())).toMatchObject({ lessons: [], stale: false });
    vi.setSystemTime(new Date('2026-12-16T12:02:00Z')); // within the 5 minutes, in another isolate: from the cache, no new request
    calls = 0;
    expect(await getLessons({ ...deps(), cache: { match: (k: string) => (caches as unknown as { default: Cache }).default.match(k), put: () => Promise.resolve() } as unknown as Cache })).toMatchObject({ lessons: [], stale: false });
    expect(calls).toBe(1);
  });

  it('a reshaped answer (no classes list) is still an outage', async () => {
    upstream(() => new Response(JSON.stringify({ error: 'maintenance' })));
    expect(await getLessons(deps())).toBeNull();
  });
});
