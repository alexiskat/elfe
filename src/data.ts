import { normaliseSlot } from './normalise';
import { otherDays } from './providers';
import type { DayData, RawSlot, Slot } from './types';
import { venueById } from './venues';

export type Deps = { fetch: typeof fetch; cache: Cache; now: () => Date; venueIds: number[]; db?: D1Database };

const API = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable';
const KEY = 'https://elfe.cc/_data';
export const TIMEOUT_MS = 4000;
const CONCURRENCY = 6;
export const UA = { 'user-agent': 'elfe.cc (unofficial timetable viewer)' };

export async function readCache<T>(cache: Cache, key: string): Promise<T | null> {
  const hit = await cache.match(key);
  return hit ? ((await hit.json()) as T) : null;
}
export const writeCache = (cache: Cache, key: string, body: unknown, maxAge: number) =>
  cache.put(key, new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${maxAge}` } }));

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
// towards the free plan's 50-subrequest limit.
const KEEP_S = 86400;
const isFresh = (d: DayData, now: Date) => now.getTime() - Date.parse(d.fetchedAt) < (d.staleVenues.length ? 60_000 : 600_000);

const byStart = (a: Slot, b: Slot) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title);

/**
 * Sessions for one date: every venue, or just `venueId` (1 upstream call instead of 17).
 * Fresh for 10 min (1 min if any venue failed). A one-venue request reuses a fresh all-venues day.
 */
export async function buildDay(date: string, deps: Deps, venueId?: number): Promise<DayData> {
  if (venueId === undefined) return fetchDay(date, deps, `${KEY}/day/${date}`);
  const all = deps.venueIds.includes(venueId) ? await readCache<DayData>(deps.cache, `${KEY}/day/${date}`) : null;
  if (all && isFresh(all, deps.now())) return { ...all, slots: all.slots.filter((s) => s.venueId === venueId), staleVenues: all.staleVenues.filter((v) => v === venueId) };
  return fetchDay(date, { ...deps, venueIds: [venueId] }, `${KEY}/day/${date}/v/${venueId}`);
}

async function fetchDay(date: string, deps: Deps, key: string): Promise<DayData> {
  const lastGood = await readCache<DayData>(deps.cache, key);
  if (lastGood && isFresh(lastGood, deps.now())) return lastGood;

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
  const day: DayData = { date, fetchedAt: deps.now().toISOString(), slots: slots.sort(byStart), staleVenues };
  await writeCache(deps.cache, key, day, KEEP_S);
  return day;
}

/** One venue's next 8 days. Cached the same way as buildDay. */
export async function buildVenue(postId: number, deps: Deps): Promise<DayData[]> {
  const key = `${KEY}/venue/${postId}`;
  const hit = await readCache<DayData[]>(deps.cache, key);
  if (hit) return hit;

  const body = await getJson(deps, `${API}/initial?post_id=${postId}&load_by_venue=false`);
  const fetchedAt = deps.now().toISOString();
  if (!body || !Array.isArray(body.table)) {
    const lastGood = (await readCache<DayData[]>(deps.cache, key + '?lastgood')) ?? [];
    const days = lastGood.map((d) => ({ ...d, staleVenues: [postId] }));
    await writeCache(deps.cache, key, days, 60);
    return days;
  }
  const days: DayData[] = (body.table as { date: string; slots: unknown }[]).map((d) => ({
    date: d.date, fetchedAt, slots: normaliseAll(d.slots).sort(byStart), staleVenues: [],
  }));
  await writeCache(deps.cache, key, days, 600);
  await writeCache(deps.cache, key + '?lastgood', days, 86400);
  return days;
}

/**
 * Several dates: the all-venues day (`main`) plus single venues (`ids`), plus other providers' sessions
 * (`others`, fetched once for all the dates), merged by start time.
 */
export async function buildDays(dates: string[], deps: Deps, plan: { main: boolean; ids: number[]; others?: boolean } = { main: true, ids: [] }): Promise<DayData[]> {
  const others = plan.others ? await otherDays(dates, deps) : null;
  return Promise.all(dates.map(async (date) => {
    const el = await Promise.all([...(plan.main ? [buildDay(date, deps)] : []), ...plan.ids.map((id) => buildDay(date, deps, id))]);
    const o = others?.get(date);
    const parts = o ? [...el, { date, fetchedAt: '', ...o }] : el; // fetchedAt: "Updated N min ago" is Edinburgh Leisure's
    if (!parts.length) return { date, fetchedAt: deps.now().toISOString(), slots: [], staleVenues: [] };
    return {
      date,
      fetchedAt: parts.map((p) => p.fetchedAt).filter(Boolean).sort()[0] ?? deps.now().toISOString(),
      slots: parts.flatMap((p) => p.slots).sort(byStart),
      staleVenues: parts.flatMap((p) => p.staleVenues),
    };
  }));
}
