// Cache and refresh (ADR 0001): one cache entry per key, refreshed only when a visitor asks and the copy is old.
// Costs one cache read, plus the loader's own requests and one cache write when the copy isn't fresh; one more write
// when it refreshes in the background (that counts towards the same request's limit). Every timetable and lesson list
// goes through here: Edinburgh Leisure's days and venue weeks, the ski slope, Oriam, AquaDash, lessons.
import type { Deps } from './data';

export interface Policy<T> {
  freshMs: number | ((value: T, fetchedAt: string) => number); // how long a copy is good for; may depend on it (a partly failed day: 1 min)
  oldMs?: number;                            // how much longer it's still served, at once, while one visitor's request refreshes it in the background
  retryMs: number;                           // after a failed load, how long to serve the last copy before asking again
  keepS: number;                             // how long a copy may stand in for a failed load, counted from when it was fetched
}
export interface Cached<T> { value: T | null; fetchedAt: string; stale: boolean }
interface Entry<T> { value: T | null; fetchedAt: string; failedAt?: string; refreshingAt?: string }
const REFRESH_MS = 30_000; // longer than any load: a refresh that died is tried again after this

// A cache that can't be read or written (past the subrequest limit, say) costs a refetch, never the page.
const skip = (e: unknown) => { console.warn(`elfe: cache unavailable: ${e instanceof Error ? e.message : String(e)}`); return null; };
async function readCache<T>(cache: Cache, key: string): Promise<T | null> {
  try {
    const hit = await cache.match(key);
    return hit ? ((await hit.json()) as T) : null;
  } catch (e) { return skip(e); }
}
const writeCache = (cache: Cache, key: string, body: unknown, maxAge: number) =>
  cache.put(key, new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${maxAge}` } })).catch(skip);

const ms = (iso: string) => (iso ? Date.parse(iso) : -Infinity);
// An entry written before this module (another shape) counts as missing: one refetch, once.
const read = async <T>(deps: Deps, key: string) => {
  const e = await readCache<Entry<T>>(deps.cache, key);
  return e && 'value' in e ? e : null;
};
const freshFor = <T>(p: Policy<T>, e: Entry<T>) => (typeof p.freshMs === 'function' ? p.freshMs(e.value!, e.fetchedAt) : p.freshMs);
const isFresh = <T>(e: Entry<T>, p: Policy<T>, now: number) => e.value !== null && !e.failedAt && now - ms(e.fetchedAt) < freshFor(p, e);

/**
 * The value under `key`: the cached copy while fresh, else `load(last)`. `load` gets the last good value (to fill
 * gaps in a partial answer) and returns null when it couldn't get one; an empty list is an answer, not a failure.
 * After a failure the last good copy (up to `keepS` old) comes back with stale: true, and `load` isn't called
 * again for `retryMs`. A copy just past fresh (`oldMs`) is returned at once and refreshed after the response, by one
 * visitor's request at a time (nearly: two in the same instant can both start). value is null only when there has
 * never been a good copy within `keepS`.
 */
export async function cached<T>(deps: Deps, key: string, policy: Policy<T>, load: (last: T | null) => Promise<T | null>): Promise<Cached<T>> {
  const now = deps.now().getTime();
  const e = await read<T>(deps, key);
  if (e && isFresh(e, policy, now)) return { value: e.value, fetchedAt: e.fetchedAt, stale: false };
  const kept = e && now - ms(e.fetchedAt) < policy.keepS * 1000 ? e.value : null;
  if (e?.failedAt && now - ms(e.failedAt) < policy.retryMs) return { value: kept, fetchedAt: kept === null ? '' : e.fetchedAt, stale: true };
  const left = (from: string) => policy.keepS - Math.floor((now - ms(from)) / 1000);
  const refresh = () => reload(deps, key, policy, load, kept, e?.fetchedAt ?? '', left);
  if (deps.waitUntil && e && kept !== null && now - ms(e.fetchedAt) < freshFor(policy, e) + (policy.oldMs ?? 0)) {
    if (!e.refreshingAt || now - ms(e.refreshingAt) >= REFRESH_MS) {
      deps.waitUntil((async () => {
        await writeCache(deps.cache, key, { ...e, refreshingAt: new Date(now).toISOString() } satisfies Entry<T>, left(e.fetchedAt));
        await refresh();
      })().catch(skip));
    }
    return { value: kept, fetchedAt: e.fetchedAt, stale: !!e.failedAt };
  }
  return refresh();
}

/** Load and store: the new value, or the kept copy with a note of the failure. */
async function reload<T>(deps: Deps, key: string, policy: Policy<T>, load: (last: T | null) => Promise<T | null>, kept: T | null, keptAt: string, left: (from: string) => number): Promise<Cached<T>> {
  const now = deps.now().getTime();
  const value = await load(kept);
  if (value !== null) {
    const fetchedAt = new Date(now).toISOString();
    await writeCache(deps.cache, key, { value, fetchedAt } satisfies Entry<T>, policy.keepS);
    return { value, fetchedAt, stale: false };
  }
  const fetchedAt = kept === null ? '' : keptAt;
  await writeCache(deps.cache, key, { value: kept, fetchedAt, failedAt: new Date(now).toISOString() } satisfies Entry<T>, Math.max(kept === null ? 0 : left(fetchedAt), Math.ceil(policy.retryMs / 1000)));
  return { value: kept, fetchedAt, stale: true };
}

/** The cached copy under `key` and whether it's fresh, or null; never loads. One cache read. */
export async function peek<T>(deps: Deps, key: string, policy: Policy<T>): Promise<{ value: T; fresh: boolean } | null> {
  const e = await read<T>(deps, key);
  return e && e.value !== null ? { value: e.value, fresh: isFresh(e, policy, deps.now().getTime()) } : null;
}
