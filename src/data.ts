import { cached, peekFresh, type Policy } from './cache';
import { normaliseSlot } from './normalise';
import { providerDays } from './providers';
import type { Provider } from './providers/provider';
import { londonDate } from './time';
import type { DayData, RawSlot, Slot } from './types';
import { TIMEOUT_MS, UA } from './upstream';
import { GOLF_IDS, venueById } from './venues';
export { TIMEOUT_MS, UA };

export type Deps = { fetch: typeof fetch; cache: Cache; now: () => Date; venueIds: number[]; db?: D1Database };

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
const DAY: Policy<DayData> = { freshMs: (d) => (d.staleVenues.length ? 60_000 : 600_000), retryMs: 60_000, keepS: 86400 };
// One venue's week: fresh 10 min; after a failure, the last good week (up to a day old) for a minute.
const WEEK: Policy<DayData[]> = { freshMs: 600_000, retryMs: 60_000, keepS: 86400 };

const golfKey = (date: string) => `${KEY}/day/${date}/golf`;
const byStart = (a: Slot, b: Slot) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title);

/**
 * Sessions for one date: every venue, or just `venueId` (1 upstream call instead of 17).
 * Fresh for 10 min (1 min if any venue failed). A one-venue request reuses a fresh all-venues (or all-golf) day.
 */
export async function buildDay(date: string, deps: Deps, venueId?: number): Promise<DayData> {
  if (venueId === undefined) return fetchDay(date, deps, `${KEY}/day/${date}`);
  const group = deps.venueIds.includes(venueId) ? `${KEY}/day/${date}` : GOLF_IDS.includes(venueId) ? golfKey(date) : null;
  const all = group && await peekFresh(deps, group, DAY);
  if (all) return { ...all, slots: all.slots.filter((s) => s.venueId === venueId), staleVenues: all.staleVenues.filter((v) => v === venueId) };
  return fetchDay(date, { ...deps, venueIds: [venueId] }, `${KEY}/day/${date}/v/${venueId}`);
}

/** Every golf course's tee times for one date, as one cache entry: read, 6 fetches, write. */
const buildGolfDay = (date: string, deps: Deps) => fetchDay(date, { ...deps, venueIds: GOLF_IDS }, golfKey(date));

async function fetchDay(date: string, deps: Deps, key: string): Promise<DayData> {
  return (await cached(deps, key, DAY, (lastGood) => loadDay(date, deps, lastGood))).value!;
}

async function loadDay(date: string, deps: Deps, lastGood: DayData | null): Promise<DayData> {
  const results = await pool(deps.venueIds, CONCURRENCY, async (id) => {
    const body = await getJson(deps, `${API}/date?post_id=${id}&date=${date}`);
    return { id, slots: body && Array.isArray(body.slots) ? normaliseAll(body.slots) : null };
  });

  const staleVenues: number[] = [];
  const slots: Slot[] = [];
  for (const r of results) {
    if (r.slots) slots.push(...r.slots);
    else {
      staleVenues.push(r.id);
      slots.push(...(lastGood?.slots.filter((s) => s.venueId === r.id) ?? []));
    }
  }
  // A venue EL added that venues.json doesn't know yet: its slots still show (by name); the logs say to refresh.
  const unknown = new Map(slots.filter((s) => !venueById(s.venueId)).map((s) => [s.venueId, s.venueName]));
  for (const [id, name] of unknown) console.warn(`elfe: slots for venue ${id} (${name}) not in venues.json; run node scripts/venues.ts`);
  return { date, fetchedAt: deps.now().toISOString(), slots: slots.sort(byStart), staleVenues };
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
export async function buildDays(dates: string[], deps: Deps, plan: { main: boolean; golf?: boolean; ids: number[]; providers?: Provider[] } = { main: true, ids: [] }): Promise<DayData[]> {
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
