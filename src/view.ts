// What the visitor asked to see: days, activities, kids, time and venues.
// The path is the starting point ("/", "/weekend", "/tomorrow/fitness"); query params override it.
import { CHIP_CATS, isChip } from './filter';
import { londonMinutes, weekDays, windowDates } from './time';
import { venueBySlug, venues } from './venues';
import type { Slot, Venue, WindowName } from './types';

export const WHATS = ['swim', 'gym', 'fitness', 'team', 'climb', 'snow', 'golf'] as const;
export type What = (typeof WHATS)[number];
export interface View {
  days: string[];      // YYYY-MM-DD, in date order, within the next 7 days
  what: What[];        // empty = every activity except golf (ticked on its own)
  kids: boolean;       // only sessions for kids (AND with what)
  from: number | null; // hour, inclusive
  to: number | null;   // hour, exclusive
  venues: Venue[];     // empty = all venues
  spaces: boolean;     // Has spaces: hide full sessions (drop-ins and unknown counts stay)
}

const isWindow = (s: string): s is WindowName => s === 'today' || s === 'tomorrow' || s === 'weekend';
export const list = (q: URLSearchParams, name: string) => q.getAll(name).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
export const hour = (v: string | null) => (v !== null && /^\d{1,2}$/.test(v) && +v <= 23 ? +v : null);

export const defaultView = (now: Date): View => ({ days: [weekDays(now)[0].date], what: ['swim'], kids: false, from: null, to: null, venues: [], spaces: false });

/** null when the path is not a timetable page (a window, a venue, or either with a chip). */
export function parseView(pathname: string, q: URLSearchParams, now: Date): View | null {
  const parts = pathname.split('/').filter(Boolean);
  const v = defaultView(now);
  const week = weekDays(now);
  let chip: string | undefined;
  if (parts[0] === 'venues') {
    // /venues/{slug}[/{chip}]: that venue, the whole week (golf courses only have tee times)
    const venue = venueBySlug(parts[1] ?? '');
    if (!venue || parts.length > 3) return null;
    v.days = week.map((d) => d.date);
    v.what = venue.golf ? ['golf'] : [];
    v.venues = [venue];
    chip = parts[2];
  } else if (parts.length) {
    if (parts.length > 2 || !isWindow(parts[0])) return null;
    v.days = windowDates(parts[0], now);
    v.what = [];
    chip = parts[1];
  }
  if (chip !== undefined) {
    if (!isChip(chip)) return null;
    if (chip === 'kids') v.kids = true;
    else v.what = [chip];
  }
  if (q.has('days')) {
    const keys = list(q, 'days');
    const dates = week.filter((d) => keys.includes(d.key)).map((d) => d.date);
    v.days = dates.length ? dates : [week[0].date];
  }
  // Present but empty (the form's hidden field, or "all") means every activity.
  if (q.has('what')) v.what = WHATS.filter((w) => list(q, 'what').includes(w));
  if (q.has('who')) v.kids = q.get('who') === 'kids';
  if (q.has('from')) v.from = hour(q.get('from'));
  if (q.has('to')) v.to = hour(q.get('to'));
  if (q.has('spaces')) v.spaces = q.get('spaces') === '1';
  if (q.has('venue')) v.venues = [...new Set(list(q, 'venue').map(venueBySlug).filter((x): x is Venue => !!x))]; // once each: at most 23 venues, so the upstream call budget holds
  return v;
}

/** The shortest query that parses back to this view from "/"; "" for the default view. */
export function viewQuery(v: View, now: Date, base: View = defaultView(now)): string {
  const week = weekDays(now);
  const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((x) => b.includes(x));
  const out: string[] = [];
  if (!same(v.days, base.days)) out.push('days=' + week.filter((d) => v.days.includes(d.date)).map((d) => d.key).join(','));
  if (!same(v.what, base.what)) out.push('what=' + (v.what.length ? WHATS.filter((w) => v.what.includes(w)).join(',') : 'all'));
  if (v.kids) out.push('who=kids');
  if (v.from !== null) out.push(`from=${v.from}`);
  if (v.to !== null) out.push(`to=${v.to}`);
  if (!same(v.venues, base.venues)) out.push('venue=' + v.venues.map((x) => x.slug).join(','));
  if (v.spaces) out.push('spaces=1');
  return out.join('&');
}

/** Where this view lives: one venue → /venues/{slug} plus what differs from that page's defaults; else /?query. */
export function viewPath(v: View, now: Date): string {
  if (v.venues.length === 1) {
    const path = `/venues/${v.venues[0].slug}`;
    const q = viewQuery(v, now, parseView(path, new URLSearchParams(), now)!);
    return q ? `${path}?${q}` : path;
  }
  const q = viewQuery(v, now);
  return q ? `/?${q}` : '/';
}

const golfOnly = (s: Slot) => s.cats.length > 0 && s.cats.every((c) => c === CHIP_CATS.golf);

export function matchSlot(s: Slot, v: View): boolean {
  if (v.what.length ? !v.what.some((w) => s.cats.includes(CHIP_CATS[w])) : golfOnly(s)) return false;
  if (v.kids && !s.cats.includes(CHIP_CATS.kids)) return false;
  const mins = londonMinutes(s.start);
  if (v.from !== null && mins < v.from * 60) return false;
  if (v.to !== null && mins >= v.to * 60) return false;
  if (v.venues.length && !v.venues.some((x) => x.postId === s.venueId)) return false;
  if (v.spaces && s.spaces === 0) return false;
  return true;
}

// Free plan: 50 subrequests per request, and every Cache API read/write counts as one too.
// main = Edinburgh Leisure's 17 leisure venues, cached together as one day. Golf courses are only fetched when golf is picked.
// A few picked venues are fetched one by one; more than that costs the same as `main`.
// others = other providers (climbing walls, the ski slope, Oriam, team sports): one read for the whole request, not per day (src/providers).
const FEW = 5;
const CALL_BUDGET = 48;
const ID_COST = 4; // one venue's day: read the all-venues day, read its own, fetch, write
export const OTHERS_COST = 10; // ski slope: cache read, 2 fetches, cache write; Oriam: the same with 3 fetches; daily data: 1 database read
export const MAIN_VENUES = venues.filter((x) => !x.golf && !x.provider);
export interface FetchPlan { main: boolean; ids: number[]; others: boolean }
const OTHER_WHATS: What[] = ['climb', 'snow', 'fitness', 'team']; // fitness: Oriam's classes

export function fetchPlan(v: View): FetchPlan {
  const golf = v.what.includes('golf');
  const el = !v.what.length || v.what.some((w) => w !== 'golf' && w !== 'snow' && w !== 'team'); // Ratho's climbing is Edinburgh Leisure's
  const wanted = (x: Venue) => !x.provider && (x.golf ? golf : el);
  const others = (!v.what.length || v.what.some((w) => OTHER_WHATS.includes(w))) && (!v.venues.length || v.venues.some((x) => x.provider));
  if (v.venues.length && v.venues.length <= FEW) return { main: false, ids: v.venues.filter(wanted).map((x) => x.postId), others };
  const picked = v.venues.length ? v.venues : venues;
  return { main: el && picked.some((x) => !x.golf && !x.provider), ids: golf ? picked.filter((x) => x.golf).map((x) => x.postId) : [], others };
}

/** How many of the picked days the server renders itself; the browser fetches the rest one request per day. */
export function serverDayCount(v: View): number {
  const p = fetchPlan(v);
  const perDay = (p.main ? MAIN_VENUES.length + 2 : 0) + p.ids.length * ID_COST; // main: read, 17 fetches, write
  return perDay ? Math.max(1, Math.floor((CALL_BUDGET - (p.others ? OTHERS_COST : 0)) / perDay)) : v.days.length;
}
