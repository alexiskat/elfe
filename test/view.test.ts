import { it, expect, describe } from 'vitest';
import { parseView, viewQuery, viewPath, matchSlot, fetchPlan, serverDayCount } from '../src/view';
import { GOLF_IDS, venueBySlug } from '../src/venues';
import type { Slot } from '../src/types';

const wed = new Date('2026-12-16T12:00:00Z'); // Wednesday
const q = (s: string) => new URLSearchParams(s);
const view = (path: string, query = '') => parseView(path, q(query), wed)!;
const rcp = venueBySlug('royal-commonwealth-pool')!;

describe('parseView', () => {
  it('/ is today + swimming', () => {
    expect(view('/')).toEqual({ days: ['2026-12-16'], what: ['swim'], kids: false, from: null, to: null, venues: [], spaces: false });
  });
  it('the indexed paths set days and activity', () => {
    expect(view('/today')).toMatchObject({ days: ['2026-12-16'], what: [] });
    expect(view('/weekend')).toMatchObject({ days: ['2026-12-19', '2026-12-20'], what: [] });
    expect(view('/tomorrow/fitness')).toMatchObject({ days: ['2026-12-17'], what: ['fitness'], kids: false });
    expect(view('/weekend/kids')).toMatchObject({ what: [], kids: true });
  });
  it('rejects anything else', () => {
    expect(parseView('/nope', q(''), wed)).toBeNull();
    expect(parseView('/today/tennis', q(''), wed)).toBeNull();
    expect(parseView('/today/swim/x', q(''), wed)).toBeNull();
  });
  it('a venue path is that venue, the whole week, everything (golf courses: golf)', () => {
    const week = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
    expect(view('/venues/royal-commonwealth-pool')).toEqual({ days: week, what: [], kids: false, from: null, to: null, venues: [rcp], spaces: false });
    expect(view('/venues/royal-commonwealth-pool/swim')).toMatchObject({ what: ['swim'], venues: [rcp] });
    expect(view('/venues/royal-commonwealth-pool/kids')).toMatchObject({ what: [], kids: true });
    expect(view('/venues/braid-hills-golf-course')).toMatchObject({ what: ['golf'], venues: [venueBySlug('braid-hills-golf-course')] });
    expect(parseView('/venues', q(''), wed)).toBeNull();
    expect(parseView('/venues/atlantis', q(''), wed)).toBeNull();
    expect(parseView('/venues/royal-commonwealth-pool/tennis', q(''), wed)).toBeNull();
    expect(parseView('/venues/royal-commonwealth-pool/swim/x', q(''), wed)).toBeNull();
  });
  it('reads your example: Mon, Wed, Fri kids swimming after 12:00', () => {
    expect(view('/', 'days=mon,wed,fri&what=swim&who=kids&from=12')).toEqual({
      days: ['2026-12-16', '2026-12-18', '2026-12-21'], what: ['swim'], kids: true, from: 12, to: null, venues: [], spaces: false,
    });
  });
  it('reads a plain form submit (repeated params and the empty hidden fields)', () => {
    expect(view('/', 'days=&days=thu&days=sat&what=&what=gym&what=swim&venue=royal-commonwealth-pool')).toMatchObject({
      days: ['2026-12-17', '2026-12-19'], what: ['swim', 'gym'], venues: [rcp],
    });
  });
  it('what=all, or nothing ticked, means every activity', () => {
    expect(view('/', 'what=all').what).toEqual([]);
    expect(view('/', 'what=').what).toEqual([]);
  });
  it('falls back on junk', () => {
    expect(view('/', 'days=xyz&from=99&to=ab&venue=atlantis')).toMatchObject({ days: ['2026-12-16'], from: null, to: null, venues: [] });
  });
});

describe('viewQuery', () => {
  it('is empty for the default view', () => expect(viewQuery(view('/'), wed)).toBe(''));
  it('writes a short readable query', () => {
    expect(viewQuery(view('/', 'days=mon,wed,fri&what=swim&who=kids&from=12'), wed)).toBe('days=wed,fri,mon&who=kids&from=12');
    expect(viewQuery(view('/weekend'), wed)).toBe('days=sat,sun&what=all');
    expect(viewQuery(view('/', 'what=gym,fitness&to=17&venue=royal-commonwealth-pool'), wed)).toBe('what=gym,fitness&to=17&venue=royal-commonwealth-pool');
  });
  it('round-trips', () => {
    const v = view('/', 'days=thu,sun&what=gym&who=kids&from=6&to=9&venue=royal-commonwealth-pool');
    expect(view('/', viewQuery(v, wed))).toEqual(v);
  });
});

describe('matchSlot', () => {
  const s = (o: Partial<Slot> = {}): Slot => ({
    id: '1', title: 'Junior swim', group: '', venueId: 3272, venueName: '', room: '', start: '2026-12-21T13:00:00.000Z', end: '',
    spaces: 3, capacity: 10, cats: ['pool', 'kids-family'], details: '', ...o,
  });
  const v = (query: string) => view('/', query);
  it('your example: kids swimming after 12:00', () => {
    expect(matchSlot(s(), v('who=kids&from=12'))).toBe(true);
    expect(matchSlot(s({ start: '2026-12-21T11:30:00.000Z' }), v('who=kids&from=12'))).toBe(false);
    expect(matchSlot(s({ cats: ['pool'] }), v('who=kids'))).toBe(false);
    expect(matchSlot(s({ cats: ['fitness-classes', 'kids-family'] }), v('who=kids'))).toBe(false);
  });
  it('what is any-of; all matches everything except golf', () => {
    expect(matchSlot(s({ cats: ['gym-cardio'] }), v('what=swim,gym'))).toBe(true);
    expect(matchSlot(s({ cats: ['sports-games'] }), v('what=all'))).toBe(true);
    expect(matchSlot(s({ cats: ['golf'] }), v('what=all'))).toBe(false); // 210 tee times a day would bury everything
    expect(matchSlot(s({ cats: ['golf'] }), v('what=golf'))).toBe(true);
    expect(matchSlot(s({ cats: ['golf'] }), v('what=swim,golf'))).toBe(true);
  });
  it('until is exclusive, in Edinburgh time', () => {
    expect(matchSlot(s({ start: '2026-12-21T17:00:00.000Z' }), v('to=17'))).toBe(false);
    expect(matchSlot(s({ start: '2026-12-21T16:59:00.000Z' }), v('to=17'))).toBe(true);
  });
  it('venues are any-of', () => {
    expect(matchSlot(s(), v('venue=royal-commonwealth-pool'))).toBe(true);
    expect(matchSlot(s({ venueId: 1 }), v('venue=royal-commonwealth-pool'))).toBe(false);
  });
  it('Has spaces hides full sessions only: drop-ins (no count) stay', () => {
    expect(view('/', 'spaces=1').spaces).toBe(true);
    expect(view('/', 'spaces=yes').spaces).toBe(false);
    expect(matchSlot(s({ spaces: 0 }), v('spaces=1'))).toBe(false);
    expect(matchSlot(s({ spaces: 1 }), v('spaces=1'))).toBe(true);
    expect(matchSlot(s({ spaces: null }), v('spaces=1'))).toBe(true); // drop in
    expect(matchSlot(s({ spaces: 0 }), v(''))).toBe(true);
    expect(matchSlot(s({ spaces: 0, closed: true }), v('spaces=1'))).toBe(false); // closures go with Has spaces
    expect(matchSlot(s({ spaces: 0, closed: true }), v(''))).toBe(true);
    expect(matchSlot(s({ spaces: 0, closed: true, cats: ['pool'] }), v('what=swim'))).toBe(true); // closures show under Swim
    expect(matchSlot(s({ spaces: 0, closed: true, cats: [] }), v('what=swim'))).toBe(false); // …only with a category: see normalise
  });
  it('Has spaces goes in the URL', () => {
    expect(viewQuery(view('/', 'spaces=1'), wed)).toBe('spaces=1');
    expect(viewPath(view('/venues/royal-commonwealth-pool', 'spaces=1'), wed)).toBe('/venues/royal-commonwealth-pool?spaces=1');
  });
});

describe('free-plan budget (50 upstream calls per request)', () => {
  it('repeated venues count once, so a crafted URL cannot multiply upstream calls', () => {
    const v = view('/', 'what=golf&venue=' + Array(100).fill('braid-hills-golf-course').join(','));
    expect(v.venues.map((x) => x.slug)).toEqual(['braid-hills-golf-course']);
    expect(fetchPlan(v).ids).toHaveLength(1);
  });

  const golfIds = [3255, 3256, 3258, 3268, 3269, 3273];
  it('the 17 timetable venues as one cached day; golf courses only when golf is picked', () => {
    expect(fetchPlan(view('/'))).toMatchObject({ main: true, ids: [], providers: [{ name: 'AquaDash' }] });
    expect(fetchPlan(view('/', 'what=all')).providers).toHaveLength(9); // every other provider in All
    expect(fetchPlan(view('/', 'what=golf'))).toMatchObject({ main: false, golf: true, ids: [], providers: [{ name: 'Craiglockhart golf simulator' }] });
    expect([...GOLF_IDS].sort()).toEqual(golfIds);
    expect(fetchPlan(view('/')).golf).toBe(false);
    expect(fetchPlan(view('/', 'what=swim,golf'))).toMatchObject({ main: true, golf: true });
  });
  it('a few picked venues are fetched one by one, skipping ones that cannot match', () => {
    expect(fetchPlan(view('/', 'venue=royal-commonwealth-pool'))).toMatchObject({ main: false, ids: [3272], providers: [{ name: 'AquaDash' }] });
    expect(fetchPlan(view('/', 'venue=royal-commonwealth-pool,braid-hills-golf-course'))).toMatchObject({ main: false, ids: [3272], providers: [{ name: 'AquaDash' }] });
    expect(fetchPlan(view('/', 'what=golf&venue=royal-commonwealth-pool,braid-hills-golf-course'))).toEqual({ main: false, ids: [3255], providers: [] });
  });
  it('server-renders as many days as fit; the browser loads the rest', () => {
    // Calls = fetches + cache reads/writes (they share the quota). test/budget.test.ts checks real requests.
    expect(serverDayCount(view('/'))).toBe(1);                                  // 22 + AquaDash's 4 a day, + the booking site's cookie: two would be 53
    expect(serverDayCount(view('/', 'what=swim,golf'))).toBe(1);                // 22 + golf's 11 + 4 = 37 a day
    expect(serverDayCount(view('/', 'what=golf&days=mon,tue,wed,thu,fri,sat,sun'))).toBe(2); // 4 would fit; 2 keeps CPU down
    expect(serverDayCount(view('/', 'venue=royal-commonwealth-pool'))).toBeGreaterThanOrEqual(7); // 12 for any number of days, + AquaDash's 4 a day
    expect(serverDayCount(view('/venues/royal-commonwealth-pool'))).toBeGreaterThanOrEqual(7); // venue page: the whole week in one request, 40 calls
  });
});

describe('viewPath (the address bar after a filter change)', () => {
  const rt = (path: string) => { const u = new URL('https://elfe.cc' + path); return parseView(u.pathname, u.searchParams, NOW); };
  const NOW = new Date('2026-12-16T12:00:00Z'); // Wednesday
  it('keeps a venue page on /venues/{slug}, with only what differs from its defaults', () => {
    expect(viewPath(view('/venues/royal-commonwealth-pool'), NOW)).toBe('/venues/royal-commonwealth-pool');
    expect(viewPath(view('/venues/royal-commonwealth-pool', 'what=swim'), NOW)).toBe('/venues/royal-commonwealth-pool?what=swim');
    expect(viewPath(view('/', 'venue=royal-commonwealth-pool'), NOW)).toBe('/venues/royal-commonwealth-pool?days=wed&what=swim');
    expect(viewPath(view('/venues/braid-hills-golf-course'), NOW)).toBe('/venues/braid-hills-golf-course');
  });
  it('parses back to the same view', () => {
    for (const [p, q] of [['/venues/royal-commonwealth-pool', 'what=swim&who=kids&from=12'], ['/', 'venue=royal-commonwealth-pool'], ['/', 'days=sat,sun&what=gym'], ['/', 'venue=royal-commonwealth-pool,portobello-swim-centre']]) {
      const v = view(p, q);
      expect(rt(viewPath(v, NOW)), p + '?' + q).toEqual(v);
    }
  });
  it('anything else stays on /', () => {
    expect(viewPath(view('/'), NOW)).toBe('/');
    expect(viewPath(view('/', 'days=sat,sun&what=gym'), NOW)).toBe('/?days=sat,sun&what=gym');
    expect(viewPath(view('/', 'venue=royal-commonwealth-pool,portobello-swim-centre'), NOW)).toMatch(/^\/\?/);
  });
});
