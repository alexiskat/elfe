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

describe('Slack alert on a 403', () => {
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
    for (const name of ['Edinburgh Leisure (timetable)', 'Edinburgh Leisure (lessons, Course Pro)', 'AquaDash (Roller)', 'Midlothian Snowsports Centre (Legend)', 'Oriam (GladstoneGo)']) {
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
