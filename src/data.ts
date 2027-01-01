import { COOKIE_COST, liveSpaces, SPACES_COST } from './booking';
import { cached, peek, type Policy } from './cache';
import { normaliseSlot } from './normalise';
import { providerDays } from './providers';
import type { Provider } from './providers/provider';
import { londonDate } from './time';
import type { DayData, RawSlot, Slot } from './types';
import { askJson } from './upstream';
import { GOLF_IDS, MAIN_VENUES, venueById } from './venues';

export type Deps = { fetch: typeof fetch; cache: Cache; now: () => Date; venueIds: number[]; db?: D1Database; waitUntil?: (p: Promise<unknown>) => void; blocked?: Set<string>; spent?: { n: number }; careful?: boolean; booking?: { cookie?: Promise<string | null>; noCookie?: string; fault?: string } };
// waitUntil: work after the response. For this page load: blocked = sites that answered 403 (upstream.ts), spent = subrequests so far, careful = the browser says the day before was blocked, booking = the booking site's cookie, asked for once, why there was none, and a fault worth an alert (booking.ts)

const API = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable';
const KEY = 'https://elfe.cc/_data';
const CONCURRENCY = 6;

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

// Their data is untrusted: one malformed slot is dropped, never allowed to fail the whole day.
function normaliseOne(raw: unknown): Slot | null {
  try {
    const s = normaliseSlot(raw as RawSlot);
    return s && !Number.isNaN(Date.parse(s.start)) ? s : null;
  } catch {
    return null;
  }
}
const normaliseAll = (raw: unknown): Slot[] =>
  (Array.isArray(raw) ? raw : []).map(normaliseOne).filter((s): s is Slot => s !== null);
const FRESH_MS = 600_000;
const KEEP_MS = 86400_000;
// One entry per day, for every venue in it: one read and one write, as Cache API calls count towards the 50 subrequests.
const DAY: Policy<DayData> = {
  freshMs: FRESH_MS, oldMs: 300_000, retryMs: 60_000, keepS: KEEP_MS / 1000,
  part: (d) => ({ fetchedAt: d.fetchedAt, failed: d.staleVenues.length + (d.spacesFailed ? 1 : 0), blank: d.staleVenues.some((id) => d.goodAt?.[id] === undefined) }),
};
const GROUP: Policy<DayData> = { ...DAY, busy: true }; // every leisure venue or every golf course: 17 or 6 requests
const WEEK: Policy<DayData[]> = { freshMs: FRESH_MS, oldMs: 300_000, retryMs: 60_000, keepS: KEEP_MS / 1000, // one venue's
  part: (w) => ({ fetchedAt: w[0]?.fetchedAt ?? '', failed: w[0]?.spacesFailed ? 1 : 0, blank: false }),
};

// Worst-case subrequests of the loaders below, for the page budget (view.ts), on top of the fetches (see cache.ts).
const COPY = 3;                  // read, write, and a read when the load failed
const GROUP_COPY = COPY + 1 + SPACES_COST;    // and the mark, and the live spaces
const VENUE_DAY = 1 + COPY + 1 + SPACES_COST; // buildDay for one venue: a look at the group's copy first, its one fetch, and the live spaces
export interface ElPlan { main: boolean; golf?: boolean; ids: number[] }
/** What Edinburgh Leisure's part of `buildDays` costs for this many days. */
export function elCost(p: ElPlan, days: number): number {
  if (!p.main && !p.golf && !p.ids.length) return 0;
  if (!p.main && !p.golf && p.ids.length === 1) return COOKIE_COST + (days < 3 ? days * VENUE_DAY : VENUE_DAY + COPY + 1 + SPACES_COST); // venueDays: today, then the week
  return COOKIE_COST + days * ((p.main ? GROUP_COPY + MAIN_VENUES.length : 0) + (p.golf ? GROUP_COPY + GOLF_IDS.length : 0) + p.ids.length * VENUE_DAY);
}

const golfKey = (date: string) => `${KEY}/day/${date}/golf`;
const byStart = (a: Slot, b: Slot) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title);

/**
 * Sessions for one date: every venue, or just `venueId` (1 upstream call instead of 17). A one-venue request reuses
 * the all-venues (or all-golf) copy when that needs no asking, and falls back on it if the venue doesn't answer.
 */
export async function buildDay(date: string, deps: Deps, venueId?: number): Promise<DayData> {
  if (venueId === undefined) return fetchDay(date, deps, `${KEY}/day/${date}`, GROUP);
  const group = deps.venueIds.includes(venueId) ? `${KEY}/day/${date}` : GOLF_IDS.includes(venueId) ? golfKey(date) : null;
  const all = group ? await peek(deps, group, GROUP) : null;
  // when this venue's sessions in it are from: '' = it has none, as the venue has never answered
  const at = all && (all.value.staleVenues.includes(venueId) ? all.value.goodAt?.[venueId] ?? '' : all.value.fetchedAt);
  const mine = all && at ? trim({ ...all.value, fetchedAt: at, slots: all.value.slots.filter((s) => s.venueId === venueId), staleVenues: all.stale || all.value.staleVenues.includes(venueId) ? [venueId] : [] }, deps) : null;
  if (all?.settled && mine && !mine.staleVenues.length) return mine;
  return fetchDay(date, { ...deps, venueIds: [venueId] }, `${KEY}/day/${date}/v/${venueId}`, DAY, mine);
}

/** Every golf course's tee times for one date, as one cache entry. */
const buildGolfDay = (date: string, deps: Deps) => fetchDay(date, { ...deps, venueIds: GOLF_IDS }, golfKey(date), GROUP);

/** `other`: another copy of the same venue, for when it doesn't answer and that one is newer. */
async function fetchDay(date: string, deps: Deps, key: string, policy: Policy<DayData>, other: DayData | null = null): Promise<DayData> {
  const { value, stale } = await cached(deps, key, policy, (last, retry) => loadDay(date, deps, last, retry || !!deps.careful));
  if (value && !stale) return trim(value, deps);
  const last = value && (!other || value.fetchedAt >= other.fetchedAt) ? value : other;
  return { ...(last ? trim(last, deps) : { date, fetchedAt: '', slots: [] }), staleVenues: deps.venueIds };
}

/** Without the sessions of a venue that hasn't answered for a day. */
function trim(d: DayData, deps: Deps): DayData {
  const gone = d.staleVenues.filter((id) => d.goodAt?.[id] && deps.now().getTime() - Date.parse(d.goodAt[id]) >= KEEP_MS);
  return gone.length ? { ...d, slots: d.slots.filter((s) => !gone.includes(s.venueId)) } : d;
}

/**
 * Ask the venues; null if none answered. `last`: the last copy. If some venues failed in it and the rest is still
 * fresh, only those are asked (none, if it was only the booking site that failed). `retry`: the last load failed (or the day before was just blocked), so ask one venue before the rest, and a different one
 * each minute: during a block (403) that's one request, and one bad venue can't hold up the others.
 */
async function loadDay(date: string, deps: Deps, last: DayData | null, retry: boolean): Promise<DayData | null> {
  const now = deps.now();
  const again = last && (last.staleVenues.length || last.spacesFailed) && now.getTime() - Date.parse(last.fetchedAt) < FRESH_MS ? last : null;
  const ids = again ? deps.venueIds.filter((id) => again.staleVenues.includes(id)) : deps.venueIds;
  const one = async (id: number) => {
    const body = (await askJson(deps, `${API}/date?post_id=${id}&date=${date}`)) as { slots?: unknown } | null;
    return { id, slots: body && Array.isArray(body.slots) ? normaliseAll(body.slots) : null };
  };
  const probe = retry && ids.length > 0; // none left when the failed venue has since gone from venues.json
  const from = probe ? Math.floor(now.getTime() / 60_000) % ids.length : 0;
  const order = [...ids.slice(from), ...ids.slice(0, from)];
  const first = probe ? [await one(order.shift()!)] : [];
  const results = [...first, ...await pool(order, CONCURRENCY, one)];

  const staleVenues: number[] = [];
  const goodAt: Record<number, string> = {};
  const slots: Slot[] = again ? again.slots.filter((s) => !again.staleVenues.includes(s.venueId)) : [];
  for (const r of results) {
    if (r.slots) slots.push(...r.slots);
    else {
      staleVenues.push(r.id);
      const at = last?.staleVenues.includes(r.id) ? last.goodAt?.[r.id] : last?.fetchedAt; // its sessions' real age, however often it fails
      // nothing to show for it. One or two such venues failing again are broken, not a block: '' = visitors don't wait for them any more
      if (!at) { if (last?.staleVenues.includes(r.id) && last.staleVenues.length <= 2) goodAt[r.id] = ''; continue; }
      goodAt[r.id] = at;
      slots.push(...last!.slots.filter((s) => s.venueId === r.id));
    }
  }
  if (staleVenues.length === deps.venueIds.length) return null;
  // A venue EL added that venues.json doesn't know yet: its slots still show (by name); the logs say to refresh.
  const unknown = new Map(slots.filter((s) => !venueById(s.venueId)).map((s) => [s.venueId, s.venueName]));
  for (const [id, name] of unknown) console.warn(`elfe: slots for venue ${id} (${name}) not in venues.json; run node scripts/venues.ts`);
  staleVenues.sort((a, b) => a - b);
  const { set, age } = await liveSpaces(slots, date, date, deps, now.getTime(), last);
  return { date, fetchedAt: again ? again.fetchedAt : now.toISOString(), slots: slots.map(set).sort(byStart), staleVenues, ...age, ...(staleVenues.length ? { goodAt } : {}) };
}

/** One venue's next 8 days. Cached the same way as buildDay. */
export async function buildVenue(postId: number, deps: Deps): Promise<DayData[]> {
  const week = await cached(deps, `${KEY}/venue/${postId}`, WEEK, async (last) => {
    const now = deps.now();
    // only the booking site failed, and the timetable is fresh: ask just the booking site again
    let days = last?.[0]?.spacesFailed && now.getTime() - Date.parse(last[0].fetchedAt) < FRESH_MS ? last : null;
    if (!days) {
      const body = (await askJson(deps, `${API}/initial?post_id=${postId}&load_by_venue=false`)) as { table?: unknown } | null;
      if (!body || !Array.isArray(body.table)) return null;
      const fetchedAt = deps.now().toISOString();
      days = (body.table as { date: string; slots: unknown }[]).map((d) => ({ date: d.date, fetchedAt, slots: normaliseAll(d.slots).sort(byStart), staleVenues: [] }));
    }
    const { set, age } = await liveSpaces(days.flatMap((d) => d.slots), days[0]?.date ?? '', days.at(-1)?.date ?? '', deps, now.getTime(),
      last && { spacesAt: last[0]?.spacesAt, spacesFailed: last[0]?.spacesFailed, slots: last.flatMap((d) => d.slots) });
    return days.map(({ date, fetchedAt, slots, staleVenues }) => ({ date, fetchedAt, slots: slots.map(set), staleVenues, ...age }));
  });
  return week.stale ? (week.value ?? []).map((d) => ({ ...d, staleVenues: [postId] })) : week.value!;
}

/**
 * One venue on several dates: today from the day call, the rest from one week call (`elCost`, however many
 * dates). Not today from the week: it leaves out some of today's classes still to come (seen Dec 2026).
 */
async function venueDays(dates: string[], deps: Deps, id: number): Promise<DayData[]> {
  const today = londonDate(deps.now());
  const later = dates.filter((d) => d !== today);
  if (later.length < 2) return Promise.all(dates.map((d) => buildDay(d, deps, id)));
  const [first, week] = await Promise.all([later.length < dates.length ? buildDay(today, deps, id) : null, buildVenue(id, deps)]);
  const byDate = new Map(week.map((d) => [d.date, d]));
  // a date the week doesn't have (it failed, with no earlier copy) is out of date, not empty
  return dates.map((d) => (d === today ? first! : byDate.get(d) ?? { date: d, fetchedAt: '', slots: [], staleVenues: [id] }));
}

/**
 * Several dates: the all-venues day (`main`), every golf course (`golf`) and single venues (`ids`), plus other providers' sessions
 * (`providers`, fetched once for all the dates), merged by start time.
 */
export async function buildDays(dates: string[], deps: Deps, plan: ElPlan & { providers?: Provider[] } = { main: true, ids: [] }): Promise<DayData[]> {
  const asked = plan.providers?.length ? providerDays(dates, deps, plan.providers) : null; // alongside Edinburgh Leisure's
  const one = !plan.main && !plan.golf && plan.ids.length === 1 ? await venueDays(dates, deps, plan.ids[0]) : null;
  return Promise.all(dates.map(async (date, i) => {
    const el = one ? [one[i]] : await Promise.all([...(plan.main ? [buildDay(date, deps)] : []), ...(plan.golf ? [buildGolfDay(date, deps)] : []), ...plan.ids.map((id) => buildDay(date, deps, id))]);
    const o = (await asked)?.get(date);
    const parts = o ? [...el, o] : el;
    return {
      date,
      // the oldest; Edinburgh Leisure's when it's on the page (a daily timetable beside it is older on purpose). '' = nothing loaded, or nothing with an age
      fetchedAt: (el.length ? el : parts).map((p) => p.fetchedAt).filter(Boolean).sort()[0] ?? '',
      slots: parts.flatMap((p) => p.slots).sort(byStart),
      staleVenues: parts.flatMap((p) => p.staleVenues),
      exhibitions: o?.exhibitions,
      staleProviders: o?.staleProviders,
    };
  }));
}
