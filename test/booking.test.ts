// Spaces come from the booking system, as the timetable feed's own counts can be old (src/booking.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDay, buildDays, buildVenue, type Deps } from '../src/data';
import type { Slot } from '../src/types';

const NOW = new Date('2026-12-29T10:00:00Z');
const slot = (id: string, time: string, availability: string, more = {}) => ({
  id: `9${time.replace(':', '')}`, title: 'Family Fun Swimming', venuePostId: '3272', venue_name: 'Royal Commonwealth Pool', post_id: '8090',
  activity_id: id, start_time: `2026-12-29 ${time}:00`, end_time: `2026-12-29 ${time.slice(0, 2)}:54:59`, capacity: '78', availability,
  data_source: 'gladstone', category: [{ slug: 'pool' }], slot_reference: { StartDateTime: `2026-12-29T${time}:00Z` }, ...more,
});
const act = (id: string, time: string, inCentre: unknown) => ({ id, locations: [{ slots: [{ startTime: `2026-12-29T${time}:00Z`, availability: { inCentre } }] }] });

function setup(slots: unknown[], sessions: () => Response, cookie = 'Jwt=x; path=/') {
  const store = new Map<string, Response>(), urls: URL[] = [], cookies: (string | null)[] = [];
  const deps: Deps = {
    venueIds: [3272], now: () => NOW, booking: {}, blocked: new Set(),
    cache: { match: async (k: string) => store.get(k)?.clone(), put: async (k: string, r: Response) => { store.set(k, r); } } as unknown as Cache,
    fetch: (async (u: string, init?: RequestInit) => {
      const url = new URL(u);
      if (!url.hostname.endsWith('gladstonego.cloud')) return Response.json({ slots, table: [{ date: '2026-12-29', slots }, { date: '2026-12-30', slots: [] }] });
      urls.push(url);
      if (url.pathname.endsWith('/anonymous')) return new Response('', { headers: cookie ? { 'set-cookie': cookie } : {} });
      cookies.push(new Headers(init?.headers).get('cookie'));
      return sessions();
    }) as typeof fetch,
  };
  const day = async () => (await buildDays(['2026-12-29'], deps, { main: true, ids: [] }))[0].slots;
  return { deps, day, urls, cookies };
}
afterEach(() => { vi.restoreAllMocks(); });

describe('live spaces', () => {
  it('replace the feed\'s counts, session by session', async () => {
    const { day, urls, cookies } = setup([slot('A1', '11:00', '30'), slot('A1', '12:00', '28'), slot('B2', '13:00', '73')],
      () => Response.json([act('A1', '11:00', 1), act('A1', '12:00', 19), act('B2', '13:00', 67)]));
    expect((await day()).map((s) => s.spaces)).toEqual([1, 19, 67]);
    expect(cookies).toEqual(['Jwt=x']);
    expect(urls[1].searchParams.get('activityIds')).toBe('A1,B2');
    expect([urls[1].searchParams.get('dateFrom'), urls[1].searchParams.get('dateTo')]).toEqual(['2026-12-29T00:00:00.000Z', '2026-12-29T23:59:59.999Z']);
  });

  it('take Book off a session that has filled up, and put it on one with room again', async () => {
    const { day } = setup([slot('A1', '11:00', '30'), slot('B2', '12:00', '0')], () => Response.json([act('A1', '11:00', 0), act('B2', '12:00', 2)]));
    const [full, reopened] = await day();
    expect(full).toMatchObject({ spaces: 0, book: undefined });
    expect(reopened.spaces).toBe(2);
    expect(reopened.book).toContain('/book/calendar/B2');
  });

  it('a full session is listed with 0, so says Full; one the booking site leaves out says to check, and the rest keep their numbers', async () => {
    const { day } = setup([slot('A1', '11:00', '30'), slot('B2', '12:00', '7'), slot('C3', '13:00', '0')], () => Response.json([act('A1', '11:00', 3), act('B2', '12:00', 0)]));
    expect((await day()).map((s) => (s.ask ? 'ask' : s.spaces))).toEqual([3, 0, 'ask']);
  });

  it.each<[string, () => Response]>([
    ['answers', () => Response.json([act('A1', '11:00', 3)])],
    ['is blocked', () => new Response('', { status: 403 })],
  ])('leave closures and drop-ins (capacity -1) as they were when the booking system %s', async (_, sessions) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { day, urls } = setup([slot('A1', '11:00', '30'), slot('B2', '12:00', '-1', { capacity: '-1', title: 'Pool Closed' }), slot('C3', '13:00', '-1', { capacity: '-1' })], sessions);
    const [, closed, dropIn] = await day();
    expect(closed).toMatchObject({ closed: true, spaces: 0 });
    expect(closed.book).toBeUndefined();
    expect(dropIn.spaces).toBeNull();
    for (const s of [closed, dropIn]) for (const k of ['act', 'ask', 'cal']) expect(s).not.toHaveProperty(k);
    expect(urls[1].searchParams.get('activityIds')).toBe('A1');
  });

  it('are used for a venue\'s week too', async () => {
    const { deps, urls } = setup([slot('A1', '11:00', '30')], () => Response.json([act('A1', '11:00', 1)]));
    expect((await buildVenue(3272, deps))[0].slots[0].spaces).toBe(1);
    expect(urls[1].searchParams.get('dateTo')).toBe('2026-12-30T23:59:59.999Z');
  });

  it.each<[string, () => Response, string?]>([
    ['is blocked', () => new Response('', { status: 403 })],
    ['answers in another shape', () => Response.json({ error: 'x' })],
    ['lists nothing', () => Response.json([null, 'x', { id: 'A1', locations: 'x' }])],
    ['gives no cookie', () => Response.json([act('A1', '11:00', 1)]), ''],
    ['leaves the session out', () => Response.json([act('A1', '12:00', 5)])],
    ['has no number for it', () => Response.json([act('A1', '11:00', null), act('B2', '12:00', 5)])],
  ])('say "Check with venue", never the feed\'s count, when the booking system %s', async (_, sessions, cookie) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { day } = setup([slot('A1', '11:00', '30')], sessions, cookie);
    const [s] = await day();
    expect(s).toMatchObject({ spaces: null, ask: true, cal: true });
    expect(s.book).toBe('https://edinburghleisure.gladstonego.cloud/book/calendar/A1?activityDate=2026-12-29T11:00:00Z');
  });

  it('are asked for only where there are any: not for drop-ins, other systems or odd ids', async () => {
    const { day, urls } = setup([slot('A1', '11:00', '-1', { capacity: '-1' }), slot('B2', '12:00', '5', { data_source: 'roller' }), slot('C&x=1', '13:00', '5')], () => Response.json([]));
    expect(await day()).toHaveLength(3);
    expect(urls).toEqual([]);
  });

  it('take one cookie per page load, however many days', async () => {
    const { deps, urls } = setup([slot('A1', '11:00', '30')], () => Response.json([]));
    await buildDays(['2026-12-29', '2026-12-30'], deps, { main: true, ids: [] });
    expect(urls.filter((u) => u.pathname.endsWith('/anonymous'))).toHaveLength(1);
    expect(urls).toHaveLength(3);
  });
});

describe('while the booking system is blocked', () => {
  const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
  /** Visits at these minutes; each is a new page load, as in worker.ts. */
  function timeline(load: (deps: Deps) => Promise<Slot[]>) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = { up: true, left: 1, timetable: 0, booking: 0 };
    const { deps, urls } = setup([slot('A1', '11:00', '30')], () => (s.up ? Response.json([act('A1', '11:00', s.left)]) : new Response('', { status: 403 })));
    const real = deps.fetch;
    const fetch = (async (u: string, i?: RequestInit) => { if (!u.includes('gladstonego')) s.timetable++; return real(u, i); }) as typeof globalThis.fetch;
    const visit = async (min: number) => {
      s.timetable = 0; urls.length = 0;
      const [x] = await load({ ...deps, fetch, now: () => at(min), booking: {}, blocked: new Set() });
      s.booking = urls.length;
      return x.ask ? 'ask' : x.spaces;
    };
    return { s, visit };
  }
  it.each<[string, (d: Deps) => Promise<Slot[]>]>([
    ['a day', async (d) => (await buildDay('2026-12-29', d)).slots],
    ['a venue\'s week', async (d) => (await buildVenue(3272, d))[0].slots],
  ])('%s keeps recent real counts, then says to check, and asks again each minute', async (_, load) => {
    const { s, visit } = timeline(load);
    expect(await visit(0)).toBe(1);
    s.up = false;
    expect(await visit(11)).toBe(1);     // blocked: the count from 11 minutes ago, not the feed's 30
    expect(await visit(11.5)).toBe(1);
    expect(s.booking).toBe(0);           // not asked again within the minute
    expect(await visit(12.1)).toBe(1);
    expect(s.booking).toBe(2);           // asked again after it...
    expect(s.timetable).toBe(0);         // ...without asking for the timetable, which is fresh
    expect(await visit(15.1)).toBe('ask'); // too old to trust
    s.up = true; s.left = 4;
    expect(await visit(16.2)).toBe(4);
    expect(s.timetable).toBe(0);
    await visit(17.5);
    expect(s.booking).toBe(0);           // all well: nothing to ask until the copy is 10 minutes old
    await visit(21.1);
    expect(s.timetable).toBe(1);         // and the timetable keeps its own 10 minutes (last asked at 11)
  });
  it('waits for a slow answer, but not past 12 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spaces = async (takes: number) => {
      const { deps } = setup([slot('A1', '11:00', '30')], () => Response.json([act('A1', '11:00', 1)]));
      const real = deps.fetch;
      const slow = (async (u: string, i?: RequestInit) => {
        if (u.includes('/sessions')) await new Promise((ok, no) => { setTimeout(ok, takes); i!.signal!.addEventListener('abort', () => no(new Error('aborted'))); });
        return real(u, i);
      }) as typeof globalThis.fetch;
      const p = buildDay('2026-12-29', { ...deps, fetch: slow });
      await vi.advanceTimersByTimeAsync(12_000);
      const d = await p;
      return [d.slots[0].spaces, d.spacesFailed];
    };
    expect(await spaces(10_000)).toEqual([1, undefined]);
    expect(await spaces(15_000)).toEqual([null, 'failed']);
    vi.useRealTimers();
  });
  it('waits less when the timetable was slow too: a load ends within 20 s in all', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = setup([slot('A1', '11:00', '30')], () => Response.json([]));
    const real = deps.fetch;
    let now = NOW.getTime(), done = false;
    const fetch = (async (u: string, i?: RequestInit) => {
      if (u.includes('/timetable/')) now += 15_000; // the venues took 15 s
      if (u.includes('/sessions')) await new Promise((_, no) => { i!.signal!.addEventListener('abort', () => no(new Error('aborted'))); });
      return real(u, i);
    }) as typeof globalThis.fetch;
    const p = buildDay('2026-12-29', { ...deps, fetch, now: () => new Date(now) }).then((d) => { done = true; return d; });
    await vi.advanceTimersByTimeAsync(3900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(100); // 19 s in all
    expect((await p).slots[0].ask).toBe(true);
    vi.useRealTimers();
  });
  it('says so when it was a 403', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = setup([slot('A1', '11:00', '30')], () => new Response('', { status: 403 }));
    expect((await buildDay('2026-12-29', deps)).spacesFailed).toBe('blocked');
  });
  it('a first visit during a block recovers after a minute', async () => {
    const { s, visit } = timeline(async (d) => (await buildDay('2026-12-29', d)).slots);
    s.up = false;
    expect(await visit(0)).toBe('ask');
    s.up = true;
    expect(await visit(1.1)).toBe(1);
  });
});
