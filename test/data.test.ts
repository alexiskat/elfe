import { it, expect, describe, vi, afterEach } from 'vitest';
import { buildDay, buildDays, buildVenue, type Deps } from '../src/data';
import { askJson, TIMEOUT_MS } from '../src/upstream';
import { GOLF_IDS } from '../src/venues';
import dateFixture from './fixtures/date-rcp.json';
import initialFixture from './fixtures/initial-rcp.json';

class FakeCache {
  store = new Map<string, Response>();
  async match(k: RequestInfo) { const r = this.store.get(String(k instanceof Request ? k.url : k)); return r?.clone(); }
  async put(k: RequestInfo, r: Response) { this.store.set(String(k instanceof Request ? k.url : k), r.clone()); }
}

type Reply = (url: string, signal?: AbortSignal) => Promise<Response>;
function makeDeps(reply: Reply, venueIds = [3272, 3253, 3254]) {
  let calls = 0, inFlight = 0, maxInFlight = 0;
  const cache = new FakeCache();
  const fetch = (async (input: RequestInfo, init?: RequestInit) => {
    if (String(input).includes('gladstonego.cloud')) return new Response(JSON.stringify([{ id: 'X', locations: [{ slots: [{ startTime: '2026-12-16T13:00:00Z', availability: { inCentre: 1 } }] }] }]), { headers: { 'set-cookie': 'Jwt=x' } }); // live spaces: test/booking.test.ts
    calls++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try { return await reply(String(input), init?.signal ?? undefined); } finally { inFlight--; }
  }) as typeof globalThis.fetch;
  const deps: Deps = { fetch, cache: cache as unknown as Cache, now: () => new Date('2026-12-16T12:00:00Z'), venueIds };
  return { deps, cache, stats: () => ({ calls, maxInFlight }) };
}
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const okDay: Reply = async (url) => {
  const id = Number(new URL(url).searchParams.get('post_id'));
  return json({ ...dateFixture, slots: dateFixture.slots.map((s: any) => ({ ...s, venuePostId: String(id) })) });
};

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('buildDay', () => {
  it('a miss calls every venue once with at most 6 in flight', async () => {
    const ids = Array.from({ length: 17 }, (_, i) => 1000 + i);
    const { deps, stats } = makeDeps(async (u) => { await new Promise((r) => setTimeout(r, 1)); return okDay(u); }, ids);
    const day = await buildDay('2026-12-16', deps);
    expect(stats().calls).toBe(17);
    expect(stats().maxInFlight).toBeLessThanOrEqual(6);
    expect(day.staleVenues).toEqual([]);
    expect(day.slots.length).toBeGreaterThan(0);
    expect(day.fetchedAt).toBe('2026-12-16T12:00:00.000Z');
  });

  it('calls the date endpoint', async () => {
    const urls: string[] = [];
    const { deps } = makeDeps(async (u) => { urls.push(u); return okDay(u); }, [3272]);
    await buildDay('2026-12-16', deps);
    expect(urls).toEqual(['https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable/date?post_id=3272&date=2026-12-16']);
  });

  it('a second call for the same date is a cache hit with no calls', async () => {
    const { deps, stats } = makeDeps(okDay);
    await buildDay('2026-12-16', deps);
    await buildDay('2026-12-16', deps);
    expect(stats().calls).toBe(3);
  });

  it('a 500 marks the venue stale and uses its last good slots', async () => {
    let fail = false;
    const { deps, cache } = makeDeps(async (u) => (fail && u.includes('post_id=3272') ? new Response('err', { status: 500 }) : okDay(u)));
    const first = await buildDay('2026-12-16', deps);
    fail = true;
    const second = await buildDay('2026-12-16', { ...deps, now: () => new Date('2026-12-16T12:11:00Z') }); // 11 min later: no longer fresh
    expect(cache.store.size).toBe(1); // one entry per day, no separate last-good copy
    expect(second.staleVenues).toEqual([3272]);
    expect(second.slots.filter((s) => s.venueId === 3272)).toEqual(first.slots.filter((s) => s.venueId === 3272));
  });

  it('drops malformed slots instead of failing the whole day', async () => {
    const good = dateFixture.slots.slice(0, 3);
    const bad = [null, 'x', { ...good[0], start_time: null }, { ...good[0], start_time: '' }, { ...good[0], category: 'pool' }, { ...good[0], id: 'zz' }];
    const { deps } = makeDeps(async () => json({ date: '2026-12-16', slots: [...bad, ...good] }), [3272]);
    const day = await buildDay('2026-12-16', deps);
    expect(day.staleVenues).toEqual([]);
    expect(day.slots.length).toBeGreaterThanOrEqual(1);
    expect(day.slots.every((s) => !Number.isNaN(Date.parse(s.start)))).toBe(true);
  });

  it('warns (once per venue) about slots for a venue missing from venues.json, and keeps them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stray = dateFixture.slots.slice(0, 3).map((x: any) => ({ ...x, venuePostId: 99999, venue_name: 'New Pool' }));
    const { deps } = makeDeps(async () => json({ date: '2026-12-16', slots: [...stray, ...dateFixture.slots.slice(3, 5)] }), [3272]);
    const day = await buildDay('2026-12-16', deps);
    expect(day.slots.filter((s) => s.venueId === 99999)).toHaveLength(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0])).toMatch(/99999.*New Pool/);
    warn.mockRestore();
  });

  it('a 200 with an HTML page counts as a failure', async () => {
    const { deps } = makeDeps(async (u) => (u.includes('post_id=3272') ? new Response('<!doctype html><p>oops') : okDay(u)));
    const day = await buildDay('2026-12-16', deps);
    expect(day.staleVenues).toEqual([3272]);
    expect(day.slots.some((s) => s.venueId === 3272)).toBe(false);
  });

  it('an empty slots list is real "nothing on", not stale', async () => {
    const { deps } = makeDeps(async (u) => (u.includes('post_id=3272') ? json({ date: '2026-12-16', slots: [] }) : okDay(u)));
    expect((await buildDay('2026-12-16', deps)).staleVenues).toEqual([]);
  });

  it('total failure with no last good returns empty, all stale, no throw', async () => {
    const { deps } = makeDeps(async () => { throw new TypeError('network'); });
    const day = await buildDay('2026-12-16', deps);
    expect(day.slots).toEqual([]);
    expect(day.staleVenues.sort()).toEqual([3253, 3254, 3272]);
  });

  it('keeps one entry 24 h; fresh for 10 min when clean, 1 min when a venue failed', async () => {
    const at = (min: number) => () => new Date(Date.parse('2026-12-16T12:00:00Z') + min * 60_000);
    const clean = makeDeps(okDay);
    await buildDay('2026-12-16', clean.deps);
    expect(clean.cache.store.get('https://elfe.cc/_data/day/2026-12-16')!.headers.get('cache-control')).toBe('max-age=86400');
    const n = clean.stats().calls;
    await buildDay('2026-12-16', { ...clean.deps, now: at(9) });
    expect(clean.stats().calls).toBe(n);           // still fresh
    await buildDay('2026-12-16', { ...clean.deps, now: at(11) });
    expect(clean.stats().calls).toBe(n * 2);       // refetched
    const stale = makeDeps(async (u) => (u.includes('3272') ? new Response('', { status: 502 }) : okDay(u)));
    await buildDay('2026-12-16', stale.deps);
    const m = stale.stats().calls;
    await buildDay('2026-12-16', { ...stale.deps, now: at(2) });
    expect(stale.stats().calls).toBe(m + 1);       // after 1 min only the failed venue is asked again
  });

  it('asking only the failed venue again never makes the others look newer: all are asked 10 min after they were', async () => {
    const at = (min: number) => () => new Date(Date.parse('2026-12-16T12:00:00Z') + min * 60_000);
    let up = false;
    const { deps, stats } = makeDeps(async (u) => (!up && u.includes('3272') ? new Response('', { status: 403 }) : okDay(u)));
    await buildDay('2026-12-16', deps);
    up = true;
    expect(await buildDay('2026-12-16', { ...deps, now: at(8) })).toMatchObject({ fetchedAt: '2026-12-16T12:00:00.000Z', staleVenues: [] });
    expect(stats().calls).toBe(4);
    await buildDay('2026-12-16', { ...deps, now: at(9) });
    expect(stats().calls).toBe(4);
    await buildDay('2026-12-16', { ...deps, now: at(11) });
    expect(stats().calls).toBe(7);
  });

  it('drops a failing venue\'s old sessions after a day, however often it is asked', async () => {
    const at = (h: number) => () => new Date(Date.parse('2026-12-16T12:00:00Z') + h * 3600_000);
    let up = true;
    const { deps } = makeDeps(async (u) => (!up && u.includes('3272') ? new Response('', { status: 403 }) : okDay(u)));
    await buildDay('2026-12-16', deps);
    up = false;
    const has = async (h: number) => (await buildDay('2026-12-16', { ...deps, now: at(h) })).slots.some((s) => s.venueId === 3272);
    expect(await has(12)).toBe(true);
    expect(await has(23)).toBe(true);
    expect(await has(25)).toBe(false);
    expect(await has(26)).toBe(false);
  });

  it('one venue that fails falls back on an older all-venues day', async () => {
    let up = true;
    const { deps } = makeDeps(async (u) => (up ? okDay(u) : new Response('', { status: 403 })));
    const all = await buildDay('2026-12-16', deps);
    up = false;
    const one = await buildDay('2026-12-16', { ...deps, now: () => new Date('2026-12-16T12:11:00Z') }, 3272);
    expect(one.slots).toEqual(all.slots.filter((s) => s.venueId === 3272));
    expect(one.slots.length).toBeGreaterThan(0);
    expect(one).toMatchObject({ staleVenues: [3272], fetchedAt: all.fetchedAt });
  });

  describe('one venue against the all-venues copy', () => {
    const at = (min: number) => () => new Date(Date.parse('2026-12-16T12:00:00Z') + min * 60_000);
    const setup = () => {
      const s = { down: false };
      const { deps } = makeDeps(async (u) => (s.down && u.includes('3272') ? new Response('', { status: 500 }) : okDay(u)));
      const one = (min: number) => buildDay('2026-12-16', { ...deps, now: at(min) }, 3272);
      const all = (min: number) => buildDay('2026-12-16', { ...deps, now: at(min) });
      return { s, one, all };
    };

    it('keeps its own good copy when the all-venues one has nothing for it', async () => {
      const { s, one, all } = setup();
      expect((await one(0)).slots.length).toBeGreaterThan(0);
      s.down = true;
      await all(12); // cold: nothing for 3272
      for (const min of [12.5, 13.5, 14.7]) expect((await one(min)).slots.length, `${min}`).toBeGreaterThan(0);
    });

    it('shows the newer of the two, with the age of its own sessions', async () => {
      const { s, one, all } = setup();
      await all(0);
      await one(55);
      s.down = true;
      await all(60);
      expect(await one(66)).toMatchObject({ fetchedAt: at(55)().toISOString(), staleVenues: [3272] });
    });

    it('a venue down for hours says so, though the others are fresh', async () => {
      const { s, one, all } = setup();
      await all(0);
      s.down = true;
      for (let m = 11; m <= 300; m += 11) await all(m);
      expect(await one(301)).toMatchObject({ fetchedAt: at(0)().toISOString(), staleVenues: [3272] });
    });
  });

  it('one broken venue with nothing to show makes visitors wait for a retry once, not every minute', async () => {
    const jobs: Promise<unknown>[] = [];
    const { deps } = makeDeps(async (u) => (u.includes('3272') ? new Response('', { status: 500 }) : okDay(u)));
    const visit = async (min: number) => {
      const before = jobs.length;
      const d = await buildDay('2026-12-16', { ...deps, now: () => new Date(Date.parse('2026-12-16T12:00:00Z') + min * 60_000), waitUntil: (p) => { jobs.push(p); } });
      expect(d.staleVenues).toEqual([3272]);
      await Promise.all(jobs);
      return jobs.length - before;
    };
    await visit(0);
    await visit(1.1); // waits: it could have been a block
    const { value } = JSON.parse(await (await deps.cache.match('https://elfe.cc/_data/day/2026-12-16'))!.text());
    expect(value.goodAt).toEqual({ 3272: '' });
    expect(value.slots.length).toBeGreaterThan(0);
  });

  it('asks for nothing when the only failed venue has since been removed', async () => {
    const urls: string[] = [];
    const { deps } = makeDeps(async (u) => { urls.push(u); return u.includes('3272') ? new Response('', { status: 500 }) : okDay(u); });
    await buildDay('2026-12-16', deps);
    urls.length = 0;
    const d = await buildDay('2026-12-16', { ...deps, venueIds: [3253, 3254], now: () => new Date('2026-12-16T12:01:30Z') });
    expect(urls).toEqual([]);
    expect(d.staleVenues).toEqual([]);
    expect(new Set(d.slots.map((s) => s.venueId))).toEqual(new Set([3253, 3254]));
  });

  it('retries a partly failed copy stored by the version before after a minute, not ten', async () => {
    const { deps, cache, stats } = makeDeps(okDay);
    const at = '2026-12-16T12:00:00.000Z';
    cache.store.set('https://elfe.cc/_data/day/2026-12-16', new Response(JSON.stringify({ fetchedAt: at, value: { date: '2026-12-16', fetchedAt: at, slots: [], staleVenues: [3272] } })));
    const d = await buildDay('2026-12-16', { ...deps, now: () => new Date('2026-12-16T12:01:30Z') });
    expect(d.staleVenues).toEqual([]);
    expect(d.slots.length).toBeGreaterThan(0);
    expect(stats().calls).toBe(1);
  });

  it('aborts a call slower than 4 s and marks it stale', async () => {
    vi.useFakeTimers();
    const { deps } = makeDeps((u, signal) => (u.includes('3272')
      ? new Promise((_, rej) => signal!.addEventListener('abort', () => rej(new Error('aborted'))))
      : okDay(u)));
    const p = buildDay('2026-12-16', deps);
    await vi.advanceTimersByTimeAsync(4000);
    expect((await p).staleVenues).toEqual([3272]);
  });
});

describe('buildVenue', () => {
  it('returns the 8 days from the initial endpoint, cached', async () => {
    const urls: string[] = [];
    const { deps } = makeDeps(async (u) => { urls.push(u); return json(initialFixture); });
    const days = await buildVenue(3272, deps);
    await buildVenue(3272, deps);
    expect(urls).toEqual(['https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable/initial?post_id=3272&load_by_venue=false']);
    expect(days.length).toBe(8);
    expect(days[0].slots.length).toBeGreaterThan(0);
  });
  it('on failure falls back to last good and marks the venue stale', async () => {
    let fail = false;
    const { deps } = makeDeps(async () => (fail ? new Response('', { status: 500 }) : json(initialFixture)));
    const first = await buildVenue(3272, deps);
    fail = true;
    const second = await buildVenue(3272, { ...deps, now: () => new Date(deps.now().getTime() + 11 * 60_000) }); // past fresh
    expect(second.map((d) => d.slots.length)).toEqual(first.map((d) => d.slots.length));
    expect(second[0].staleVenues).toEqual([3272]);
  });
});

describe('buildDay for one venue', () => {
  it('fetches only that venue on a miss, and caches it separately', async () => {
    const { deps, stats } = makeDeps(okDay);
    const day = await buildDay('2026-12-16', deps, 3253);
    expect(stats().calls).toBe(1);
    expect(day.slots.every((s) => s.venueId === 3253)).toBe(true);
    await buildDay('2026-12-16', deps, 3253);
    expect(stats().calls).toBe(1);
  });
  it('reuses the all-venues day when it is cached', async () => {
    const { deps, stats } = makeDeps(okDay);
    await buildDay('2026-12-16', deps);
    const before = stats().calls;
    const day = await buildDay('2026-12-16', deps, 3254);
    expect(stats().calls).toBe(before);
    expect(day.slots.length).toBeGreaterThan(0);
    expect(day.slots.every((s) => s.venueId === 3254)).toBe(true);
  });
});

it('a venue outside the cached all-venues day is fetched, not filtered to nothing', async () => {
  const { deps, stats } = makeDeps(okDay); // all-venues day = 3272, 3253, 3254
  await buildDay('2026-12-16', deps);
  const before = stats().calls;
  const golf = await buildDay('2026-12-16', deps, 3255);
  expect(stats().calls).toBe(before + 1);
  expect(golf.slots.length).toBeGreaterThan(0);
});

it('buildDays merges the all-venues day with extra venues', async () => {
  const { deps, stats } = makeDeps(okDay);
  const [d] = await buildDays(['2026-12-16'], deps, { main: true, ids: [3255] });
  expect(stats().calls).toBe(4);
  expect(new Set(d.slots.map((s) => s.venueId))).toEqual(new Set([3272, 3253, 3254, 3255]));
});

it('buildDays with a few venues fetches just those and merges them by time', async () => {
  const { deps, stats } = makeDeps(okDay);
  const [d] = await buildDays(['2026-12-16'], deps, { main: false, ids: [3253, 3254] });
  expect(stats().calls).toBe(2);
  expect(new Set(d.slots.map((s) => s.venueId))).toEqual(new Set([3253, 3254]));
  expect(d.slots.map((s) => s.start)).toEqual([...d.slots.map((s) => s.start)].sort());
});

describe('golf courses', () => {
  const plan = { main: false, golf: true, ids: [] };
  it('are one cached day: every course once, then nothing, and one course\'s page reuses it', async () => {
    const { deps, cache, stats } = makeDeps(okDay);
    const [d] = await buildDays(['2026-12-16'], deps, plan);
    expect(stats().calls).toBe(6);
    expect(new Set(d.slots.map((s) => s.venueId))).toEqual(new Set(GOLF_IDS));
    expect(cache.store.size).toBe(1);
    await buildDays(['2026-12-16'], deps, plan);
    const one = await buildDay('2026-12-16', deps, 3255);
    expect(stats().calls).toBe(6);
    expect(new Set(one.slots.map((s) => s.venueId))).toEqual(new Set([3255]));
  });
  it('one failing keeps the other five, marks only itself, and is asked again after a minute', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let up = false;
    const { deps, stats } = makeDeps(async (u) => (!up && u.includes('post_id=3255') ? new Response('', { status: 403 }) : okDay(u)));
    const [d] = await buildDays(['2026-12-16'], deps, plan);
    expect(d.staleVenues).toEqual([3255]);
    expect(new Set(d.slots.map((s) => s.venueId)).size).toBe(5);
    up = true;
    const [later] = await buildDays(['2026-12-16'], { ...deps, now: () => new Date(deps.now().getTime() + 61_000) }, plan);
    warn.mockRestore();
    expect(later.staleVenues).toEqual([]);
    expect(stats().calls).toBe(7); // only the one that failed
    expect(new Set(later.slots.map((s) => s.venueId)).size).toBe(6); // and the other five are kept
  });
});

describe('buildDays for one venue on several dates', () => {
  const DATES = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']; // today first
  const both: Reply = async (u) => (u.includes('/initial') ? json(initialFixture) : okDay(u));
  const plan = { main: false, ids: [3272] };
  it('asks for today by itself, as the week can miss some of today\'s classes, and once for the rest', async () => {
    const urls: string[] = [];
    const { deps } = makeDeps(async (u) => { urls.push(u); return both(u); });
    const days = await buildDays(DATES, deps, plan);
    expect(urls.map((u) => u.replace(/.*\/timetable\/(\w+).*/, '$1')).sort()).toEqual(['date', 'initial']);
    expect(days.map((d) => d.date)).toEqual(DATES);
    const week = await buildVenue(3272, deps);
    const today = await buildDay(DATES[0], deps, 3272);
    expect(days[0].slots).toEqual(today.slots);
    expect(days[1].slots).toEqual(week[1].slots);
    expect(days[1].slots.length).toBeGreaterThan(0);
  });
  it('without today, asks only for the week; for one later date, only for that day', async () => {
    const { deps, stats } = makeDeps(both);
    await buildDays(DATES.slice(1), deps, plan);
    expect(stats().calls).toBe(1);
    const other = makeDeps(both);
    await buildDays(DATES.slice(0, 2), other.deps, plan);
    expect(other.stats().calls).toBe(2); // two day calls: no dearer than today + the week
  });
  it('when the week fails with no earlier copy, those dates are out of date, not empty, and today still shows', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = makeDeps(async (u) => (u.includes('/initial') ? new Response('', { status: 403 }) : okDay(u)));
    const days = await buildDays(DATES, deps, plan);
    warn.mockRestore();
    expect(days.map((d) => d.staleVenues)).toEqual([[], [3272], [3272], [3272]]);
    expect(days[0].slots.length).toBeGreaterThan(0);
  });
});

describe('askJson logs why an upstream request failed', () => {
  const URL_ = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable/date?post_id=3261&date=2026-12-20';
  const logged = async (reply: Reply) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await askJson(makeDeps(reply).deps, URL_)).toBeNull();
    const lines = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    return lines;
  };
  it('names the HTTP status, a bad body, a network error and the URL', async () => {
    expect(await logged(async () => new Response('blocked', { status: 403 }))).toEqual([`elfe: upstream failed: HTTP 403: ${URL_}`]);
    expect(await logged(async () => new Response('<html>'))).toEqual([`elfe: upstream failed: not JSON: ${URL_}`]);
    expect(await logged(async () => { throw new TypeError('fetch failed'); })).toEqual([`elfe: upstream failed: network error (fetch failed): ${URL_}`]);
  });
  it('names a timeout', async () => {
    vi.useFakeTimers();
    const hang: Reply = (_u, signal) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = askJson(makeDeps(hang).deps, URL_);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await result).toBeNull();
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([`elfe: upstream failed: timed out after ${TIMEOUT_MS} ms: ${URL_}`]);
  });
  it('logs nothing when it works', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await askJson(makeDeps(okDay).deps, URL_)).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});
