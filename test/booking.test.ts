// Spaces come from the booking system, as the timetable feed's own counts can be old (src/booking.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDays, buildVenue, type Deps } from '../src/data';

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

  it('are used for a venue\'s week too', async () => {
    const { deps, urls } = setup([slot('A1', '11:00', '30')], () => Response.json([act('A1', '11:00', 1)]));
    expect((await buildVenue(3272, deps))[0].slots[0].spaces).toBe(1);
    expect(urls[1].searchParams.get('dateTo')).toBe('2026-12-30T23:59:59.999Z');
  });

  it.each<[string, () => Response, string?]>([
    ['is blocked', () => new Response('', { status: 403 })],
    ['answers in another shape', () => Response.json({ error: 'x' })],
    ['gives no cookie', () => Response.json([act('A1', '11:00', 1)]), ''],
    ['leaves the session out', () => Response.json([null, 'x', { id: 'A1', locations: 'x' }, act('A1', '12:00', 5)])],
    ['has no number for it', () => Response.json([act('A1', '11:00', null)])],
  ])('keep the feed\'s count when the booking system %s', async (_, sessions, cookie) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { day } = setup([slot('A1', '11:00', '30')], sessions, cookie);
    expect((await day())[0].spaces).toBe(30);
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
