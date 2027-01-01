import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker';

// getBuiltinModule, not `import 'node:fs'`: tests are type-checked with Workers types only (as in providers.test.ts)
const node = (globalThis as unknown as { process: { getBuiltinModule(m: string): any } }).process;
const { readFileSync } = node.getBuiltinModule('node:fs');
const { DatabaseSync } = node.getBuiltinModule('node:sqlite');

const HOOK = 'https://hooks.slack.test/x';
let posts: string[], jobs: Promise<unknown>[], DB: D1Database, blocked: (url: string) => boolean;
const ctx = { waitUntil: (p: Promise<unknown>) => { jobs.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
const get = async (path: string, env: object = { DB, SLACK_WEBHOOK_URL: HOOK }, country?: string) => {
  const res = await worker.fetch(Object.assign(new Request('https://elfe.cc' + path), country ? { cf: { country } } : {}), env as never, ctx);
  while (jobs.length) await Promise.all(jobs.splice(0));
  return res;
};

beforeEach(() => {
  posts = []; jobs = []; blocked = () => true;
  const sql = new DatabaseSync(':memory:'); // real SQLite: the once-an-hour rule is in the statement
  sql.exec(readFileSync('migrations/0002_daily.sql', 'utf8'));
  DB = { prepare: (q: string) => ({ bind: (...a: string[]) => ({
    run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } }),
    all: async () => ({ results: sql.prepare(q).all(...a) }),
  }) }) } as unknown as D1Database;
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
  vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
    if (String(u) === HOOK) { posts.push(JSON.parse(String(init!.body)).text); return new Response('ok'); }
    return blocked(String(u)) ? new Response('', { status: 403 }) : new Response('', { status: 503 });
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Slack alerts', () => {
  it('names the provider, once an hour however many visitors and calls are blocked', async () => {
    await Promise.all([get('/today/gym'), get('/tomorrow/gym')]);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('Edinburgh Leisure (timetable) answered 403');
    vi.setSystemTime(new Date('2026-12-16T12:59:00Z'));
    await get('/today/gym');
    expect(posts).toHaveLength(1);
    vi.setSystemTime(new Date('2026-12-16T13:00:00Z'));
    await get('/today/gym');
    expect(posts).toHaveLength(2);
  });

  it('alerts for each provider by itself', async () => {
    await get('/?what=all');
    await get('/lessons');
    for (const name of ['Edinburgh Leisure (timetable)', 'Edinburgh Leisure (lessons, Course Pro)', 'AquaDash, EICA Ratho climbing and Craiglockhart extras (Roller)', 'Midlothian Snowsports Centre (Legend)', 'Oriam (GladstoneGo)']) {
      expect(posts.filter((p) => p.includes(name)), name).toHaveLength(1);
    }
    expect(posts).toHaveLength(5);
  });

  it('says what elfe shows meanwhile: for spaces, not "the last good copy"', async () => {
    await get('/today/gym');
    expect(posts[0]).toContain('shows the last good copy');
    const slots = [{ id: '1', title: 'Gym', venuePostId: '3272', activity_id: 'A1', capacity: '9', availability: '5', data_source: 'gladstone', start_time: '2026-12-16 13:00:00', end_time: '2026-12-16 14:00:00', category: [] }];
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => (u.includes('/timetable/') ? Response.json({ slots }) : real(u, i))));
    posts.length = 0;
    await get('/today/gym', undefined, 'US'); // it refuses everyone abroad: no alert, and the hour's one is still to come
    expect(posts).toEqual([]);
    await get('/today/gym', undefined, 'GB');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('(spaces, GladstoneGo) answered 403');
    expect(posts[0]).toContain('Check with venue');
    expect(posts[0]).not.toContain('last good copy');
    vi.setSystemTime(new Date('2026-12-16T13:00:00Z'));
    await get('/today/gym'); // country unknown: alerts, to be safe
    expect(posts).toHaveLength(2);
  });

  describe('when the booking site fails without a 403', () => {
    const START = Date.parse('2026-12-16T13:00:00Z');
    const act = (i: number, slot: object) => ({ id: `A${i}`, locations: [{ slots: [slot] }] });
    const good = (n = 5) => Response.json(Array.from({ length: n }, (_, i) => act(i, { startTime: new Date(START).toISOString(), availability: { inCentre: 3 } })));
    let sessions: () => Response | Promise<Response>, cookie: Response | null;
    const at = (hhmm: string) => vi.setSystemTime(new Date(`2026-12-16T${hhmm}:00Z`));
    const serve = (n = 5) => {
      const slots = Array.from({ length: n }, (_, i) => ({ id: String(i), title: 'Gym', venuePostId: '3272', activity_id: `A${i}`, capacity: '9', availability: '5', data_source: 'gladstone', start_time: '2026-12-16 13:00:00', end_time: '2026-12-16 14:00:00', category: [] }));
      const store = new Map<string, Response>(), real = globalThis.fetch;
      vi.stubGlobal('caches', { default: { match: async (k: string) => store.get(k)?.clone(), put: async (k: string, r: Response) => { store.set(k, r); } } });
      vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => {
        if (u.includes('/timetable/')) return Response.json({ slots: u.includes('post_id=3272&') ? slots : [] });
        if (u.endsWith('/anonymous')) return cookie ?? new Response('', { headers: { 'set-cookie': 'Jwt=x' } });
        return u.includes('/sessions') ? sessions() : real(u, i);
      }));
    };
    const visit = (country = 'GB') => get('/_data/day/2026-12-16', undefined, country);
    beforeEach(() => { cookie = null; sessions = () => good(); serve(); });

    it.each<[string, () => Response, string]>([
      ['refuses the request', () => new Response('', { status: 400 }), 'HTTP 400'],
      ['sends a web page', () => new Response('<html>'), 'not JSON'],
      ['answers in another shape', () => Response.json({ data: [] }), 'no spaces in the answer'],
      ['renames the count', () => Response.json([act(0, { startTime: '2026-12-16T13:00:00Z', availability: { left: 3 } })]), 'no spaces in the answer'],
      ['changes its times', () => Response.json([act(0, { startTime: '13:00', availability: { inCentre: 3 } })]), 'no spaces in the answer'],
    ])('alerts at once when it %s', async (_, answer, why) => {
      sessions = answer;
      await visit();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toContain('(spaces, GladstoneGo)');
      expect(posts[0]).toContain(why);
      expect(posts[0]).toContain('Check with venue');
    });

    it('alerts when it gives no cookie', async () => {
      cookie = new Response('');
      await visit();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toContain('no cookie');
    });

    it('alerts once an hour, and not for a visitor abroad', async () => {
      sessions = () => new Response('', { status: 400 });
      await visit('US');
      expect(posts).toEqual([]);
      at('12:02'); await visit();
      at('12:04'); await visit();
      at('13:01'); await visit();
      expect(posts).toHaveLength(1);
      at('13:03'); await visit();
      expect(posts).toHaveLength(2);
    });

    it.each<[string, () => Response, string]>([
      ['timeout', () => { throw new Error('aborted'); }, 'network error'],
      ['HTTP 503', () => new Response('', { status: 503 }), 'HTTP 503'],
    ])('one %s is not news, two running are', async (_, answer, why) => {
      sessions = answer; await visit();
      at('12:02'); sessions = () => good(); await visit();
      at('12:20'); sessions = answer; await visit();
      expect(posts).toEqual([]);
      at('12:22'); await visit();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toContain(why);
      expect(posts[0]).toContain('twice running');
    });

    it('counts two failures running of a venue\'s week too', async () => {
      const real = globalThis.fetch;
      const slots = Array.from({ length: 5 }, (_, i) => ({ id: String(i), title: 'Gym', venuePostId: '3272', activity_id: `A${i}`, capacity: '9', availability: '5', data_source: 'gladstone', start_time: '2026-12-16 13:00:00', end_time: '2026-12-16 14:00:00', category: [] }));
      vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => (u.includes('/initial') ? Response.json({ table: [{ date: '2026-12-16', slots }] }) : real(u, i))));
      sessions = () => new Response('', { status: 503 });
      await get('/_data/venue/3272', undefined, 'GB');
      expect(posts).toEqual([]);
      at('12:02'); await get('/_data/venue/3272', undefined, 'GB');
      expect(posts).toHaveLength(1);
    });

    it('stays quiet when all is well, or when it lists none of just a few sessions', async () => {
      await visit();
      serve(4); sessions = () => Response.json([]);
      await visit();
      expect(posts).toEqual([]);
    });
  });

  it('covers the daily refresh too', async () => {
    await worker.scheduled!({ cron: '0 5 * * *' } as ScheduledController, { DB, SLACK_WEBHOOK_URL: HOOK } as never, ctx);
    while (jobs.length) await Promise.all(jobs.splice(0));
    for (const name of ['The Climbing Hangar', 'Alien Rock (Bookwhen)']) expect(posts.filter((p) => p.includes(`${name} answered 403`)), name).toHaveLength(1);
  });

  it('stays quiet on other failures, and without a webhook', async () => {
    await get('/today/gym', { DB });
    blocked = () => false;
    await get('/today/gym');
    expect(posts).toEqual([]);
  });

  it('a database error never breaks the page', async () => {
    const broken = { prepare: () => { throw new Error('D1 down'); } };
    expect((await get('/today/gym', { DB: broken, SLACK_WEBHOOK_URL: HOOK })).status).toBe(200);
    expect(posts).toEqual([]);
  });
});
