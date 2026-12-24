import { cached, peek, type Policy } from './cache';
import { normaliseSlot } from './normalise';
import { providerDays } from './providers';
import type { Provider } from './providers/provider';
import { londonDate } from './time';
import type { DayData, RawSlot, Slot } from './types';
import { TIMEOUT_MS, UA } from './upstream';
import { GOLF_IDS, MAIN_VENUES, venueById } from './venues';
export { TIMEOUT_MS, UA };

export type Deps = { fetch: typeof fetch; cache: Cache; now: () => Date; venueIds: number[]; db?: D1Database; waitUntil?: (p: Promise<unknown>) => void }; // waitUntil: work after the response

const API = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable';
const KEY = 'https://elfe.cc/_data';
const CONCURRENCY = 6;

/**
 * GET JSON from their API; null on any failure (status, non-JSON, timeout, network). Each failure is logged with
 * its cause, so a "Couldn't reach" banner can be traced in the Worker's logs (403 = their firewall throttling).
 */
export async function getJson(deps: Deps, url: string): Promise<Record<string, unknown> | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const fail = (why: string) => { console.warn(`elfe: upstream failed: ${why}: ${url}`); return null; };
  try {
    const res = await deps.fetch(url, { headers: UA, signal: ctrl.signal });
    if (!res.ok) return fail(`HTTP ${res.status}`);
    const text = await res.text();
    try { return JSON.parse(text); } catch { return fail('not JSON'); }
  } catch (e) {
    return fail(ctrl.signal.aborted ? `timed out after ${TIMEOUT_MS} ms` : `network error (${e instanceof Error ? e.message : String(e)})`);
  } finally {
    clearTimeout(timer);
  }
}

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
// One cache entry per day, kept a day: fresh for 10 min (1 min if a venue failed), else the fallback for
// venues that fail next time. One entry = one read + one write, which matters: Cache API calls count
// towards the free plan's 50-subrequest limit. A day always loads (failed venues are marked, not fatal).
// A failed venue is asked again by itself after 1 min, so a day's 10 min count from when all its venues were asked.
const FRESH_MS = 600_000, OLD_MS = 300_000, KEEP_MS = 86400_000;
const DAY: Policy<DayData> = { freshMs: (d, loadedAt) => (d.staleVenues.length ? 60_000 : FRESH_MS - (Date.parse(loadedAt) - Date.parse(d.fetchedAt))), oldMs: OLD_MS, retryMs: 60_000, keepS: 86400 };
// One venue's week: fresh 10 min; after a failure, the last good week (up to a day old) for a minute.
const WEEK: Policy<DayData[]> = { freshMs: FRESH_MS, oldMs: OLD_MS, retryMs: 60_000, keepS: 86400 };

// Worst-case subrequests of the loaders below, for the page budget (view.ts). Each copy: a read, the fetches, a write, and a write to mark a background refresh.
const COPY = 3;
const VENUE_DAY = 1 + COPY + 1; // buildDay for one venue: a look at the group's copy first
export interface ElPlan { main: boolean; golf?: boolean; ids: number[] }
/** What Edinburgh Leisure's part of `buildDays` costs for this many days. */
export function elCost(p: ElPlan, days: number): number {
  if (!p.main && !p.golf && p.ids.length === 1) return days < 3 ? days * VENUE_DAY : VENUE_DAY + COPY + 1; // venueDays: today, then the week
  return days * ((p.main ? COPY + MAIN_VENUES.length : 0) + (p.golf ? COPY + GOLF_IDS.length : 0) + p.ids.length * VENUE_DAY);
}

const golfKey = (date: string) => `${KEY}/day/${date}/golf`;
const byStart = (a: Slot, b: Slot) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title);

/**
 * Sessions for one date: every venue, or just `venueId` (1 upstream call instead of 17).
 * Fresh for 10 min (1 min if any venue failed). A one-venue request reuses a fresh all-venues (or all-golf) day,
 * and falls back on an older one if the venue doesn't answer.
 */
export async function buildDay(date: string, deps: Deps, venueId?: number): Promise<DayData> {
  if (venueId === undefined) return fetchDay(date, deps, `${KEY}/day/${date}`);
  const group = deps.venueIds.includes(venueId) ? `${KEY}/day/${date}` : GOLF_IDS.includes(venueId) ? golfKey(date) : null;
  const all = group ? await peek(deps, group, DAY) : null;
  const mine = all ? { ...all.value, slots: all.value.slots.filter((s) => s.venueId === venueId), staleVenues: all.value.staleVenues.filter((v) => v === venueId) } : null;
  if (all?.fresh) return mine!;
  return fetchDay(date, { ...deps, venueIds: [venueId] }, `${KEY}/day/${date}/v/${venueId}`, mine);
}

/** Every golf course's tee times for one date, as one cache entry: read, 6 fetches, write. */
const buildGolfDay = (date: string, deps: Deps) => fetchDay(date, { ...deps, venueIds: GOLF_IDS }, golfKey(date));

async function fetchDay(date: string, deps: Deps, key: string, other: DayData | null = null): Promise<DayData> {
  const newer = (last: DayData | null) => (last && (!other || last.fetchedAt >= other.fetchedAt) ? last : other);
  return (await cached(deps, key, DAY, (last) => loadDay(date, deps, newer(last)))).value!;
}

/** `last`: the last copy. If some venues failed in it and the rest is under 10 min old, only those are asked again. */
async function loadDay(date: string, deps: Deps, last: DayData | null): Promise<DayData> {
  const now = deps.now();
  const again = last && last.staleVenues.length && now.getTime() - Date.parse(last.fetchedAt) < FRESH_MS ? last : null;
  const ask = again ? deps.venueIds.filter((id) => again.staleVenues.includes(id)) : deps.venueIds;
  const results = await pool(ask, CONCURRENCY, async (id) => {
    const body = await getJson(deps, `${API}/date?post_id=${id}&date=${date}`);
    return { id, slots: body && Array.isArray(body.slots) ? normaliseAll(body.slots) : null };
  });

  const staleVenues: number[] = [];
  const goodAt: Record<number, string> = {};
  const slots: Slot[] = again ? again.slots.filter((s) => !again.staleVenues.includes(s.venueId)) : [];
  for (const r of results) {
    if (r.slots) slots.push(...r.slots);
    else {
      staleVenues.push(r.id);
      const at = last?.staleVenues.includes(r.id) ? last.goodAt?.[r.id] : last?.fetchedAt; // its sessions' real age: a day old at most, however often it fails
      if (!at || now.getTime() - Date.parse(at) >= KEEP_MS) continue;
      goodAt[r.id] = at;
      slots.push(...last!.slots.filter((s) => s.venueId === r.id));
    }
  }
  // A venue EL added that venues.json doesn't know yet: its slots still show (by name); the logs say to refresh.
  const unknown = new Map(slots.filter((s) => !venueById(s.venueId)).map((s) => [s.venueId, s.venueName]));
  for (const [id, name] of unknown) console.warn(`elfe: slots for venue ${id} (${name}) not in venues.json; run node scripts/venues.ts`);
  const noneAnswered = last && staleVenues.length === deps.venueIds.length;
  const fetchedAt = again || noneAnswered ? last!.fetchedAt : now.toISOString();
  return { date, fetchedAt, slots: slots.sort(byStart), staleVenues, ...(staleVenues.length ? { goodAt } : {}) };
}

/** One venue's next 8 days. Cached the same way as buildDay. */
export async function buildVenue(postId: number, deps: Deps): Promise<DayData[]> {
  const week = await cached(deps, `${KEY}/venue/${postId}`, WEEK, async () => {
    const body = await getJson(deps, `${API}/initial?post_id=${postId}&load_by_venue=false`);
    if (!body || !Array.isArray(body.table)) return null;
    const fetchedAt = deps.now().toISOString();
    return (body.table as { date: string; slots: unknown }[]).map((d) => ({ date: d.date, fetchedAt, slots: normaliseAll(d.slots).sort(byStart), staleVenues: [] }));
  });
  return week.stale ? (week.value ?? []).map((d) => ({ ...d, staleVenues: [postId] })) : week.value!;
}

/**
 * One venue on several dates: today from the day call, the rest from one week call (at most 7 subrequests, however
 * many dates). Not today from the week: it leaves out some of today's classes still to come (seen Dec 2026).
 */
async function venueDays(dates: string[], deps: Deps, id: number): Promise<DayData[]> {
  const today = londonDate(deps.now());
  const later = dates.filter((d) => d !== today);
  if (later.length < 2) return Promise.all(dates.map((d) => buildDay(d, deps, id)));
  const [first, week] = await Promise.all([later.length < dates.length ? buildDay(today, deps, id) : null, buildVenue(id, deps)]);
  const byDate = new Map(week.map((d) => [d.date, d]));
  // a date the week doesn't have (it failed, with no earlier copy) is out of date, not empty
  return dates.map((d) => (d === today ? first! : byDate.get(d) ?? { date: d, fetchedAt: deps.now().toISOString(), slots: [], staleVenues: [id] }));
}

/**
 * Several dates: the all-venues day (`main`), every golf course (`golf`) and single venues (`ids`), plus other providers' sessions
 * (`providers`, fetched once for all the dates), merged by start time.
 */
export async function buildDays(dates: string[], deps: Deps, plan: ElPlan & { providers?: Provider[] } = { main: true, ids: [] }): Promise<DayData[]> {
  const others = plan.providers?.length ? await providerDays(dates, deps, plan.providers) : null;
  const one = !plan.main && !plan.golf && plan.ids.length === 1 ? await venueDays(dates, deps, plan.ids[0]) : null;
  return Promise.all(dates.map(async (date, i) => {
    const el = one ? [one[i]] : await Promise.all([...(plan.main ? [buildDay(date, deps)] : []), ...(plan.golf ? [buildGolfDay(date, deps)] : []), ...plan.ids.map((id) => buildDay(date, deps, id))]);
    const o = others?.get(date);
    const parts = o ? [...el, { date, fetchedAt: '', ...o }] : el; // fetchedAt: "Updated N min ago" is Edinburgh Leisure's
    if (!parts.length) return { date, fetchedAt: deps.now().toISOString(), slots: [], staleVenues: [] };
    return {
      date,
      fetchedAt: parts.map((p) => p.fetchedAt).filter(Boolean).sort()[0] ?? deps.now().toISOString(),
      slots: parts.flatMap((p) => p.slots).sort(byStart),
      staleVenues: parts.flatMap((p) => p.staleVenues),
      staleProviders: o?.staleProviders,
    };
  }));
}
