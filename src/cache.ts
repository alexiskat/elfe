// Cache and refresh (ADR 0001): one cache entry per key, refreshed only when a visitor asks and the copy is old.
// Every timetable and lesson list goes through here: Edinburgh Leisure's days and venue weeks, the ski slope, Oriam,
// AquaDash, lessons. What a failed or partly failed load means is decided here and nowhere else.
// Costs a cache read; when the copy isn't fresh also the loader's own requests, a write, one more read if the load
// failed, and for `busy` loads a write that marks them. A background refresh counts towards the same request's limit.
import type { Deps } from './data';

export interface Policy<T> {
  freshMs: number;  // how long a copy is good for
  oldMs?: number;   // how much longer it's still served, at once, while a visitor's request refreshes it in the background
  retryMs: number;  // after a failed or partly failed load, how long before asking again
  keepS: number;    // how long a copy may stand in for a failed load, counted from when it was fetched
  busy?: true;      // a load is many requests: mark it, so visitors who arrive meanwhile wait for it instead of starting their own
  /** For a value that can be partly failed: when all of it was last asked for, how many parts failed, and whether a failed part has nothing to show. */
  part?: (value: T) => { fetchedAt: string; failed: number; blank: boolean };
}
/** stale: the last load got nothing, so this is an earlier copy (or null). fetchedAt: '' when value is null. */
export interface Cached<T> { value: T | null; fetchedAt: string; stale: boolean }
// failedAt: the last load failed, wholly (stale) or partly. loadingAt: a visitor's request is loading a new copy.
interface Entry<T> { value: T | null; fetchedAt: string; failedAt?: string; stale?: true; loadingAt?: string }
export const LOADING_MS = 20_000; // longer than any load: one that died is started again after this
export const LOOKS_MS = [2000, 4000, 7000, 13_000, LOADING_MS]; // after a load began, when the visitors waiting for it look again: one cache read each
export const MAX_WAIT_MS = 13_000; // and how long one visitor waits at most

// A cache that can't be read or written (past the subrequest limit, say) costs a refetch, never the page.
const skip = (e: unknown) => { console.warn(`elfe: cache unavailable: ${e instanceof Error ? e.message : String(e)}`); return null; };
const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : -Infinity);
// An entry in another shape (written before this module) counts as missing: one refetch, once.
async function read<T>(deps: Deps, key: string): Promise<Entry<T> | null> {
  if (deps.spent) deps.spent.n++;
  try {
    const hit = await deps.cache.match(key);
    const e = hit ? ((await hit.json()) as Entry<T>) : null;
    return e && 'value' in e ? e : null;
  } catch (e) { return skip(e); }
}
/** Kept until its copy is `keepS` old; one with no copy just long enough to remember the failure. */
async function write<T>(deps: Deps, key: string, p: Policy<T>, e: Entry<T>): Promise<void> {
  const left = e.value === null ? 0 : p.keepS - Math.floor((deps.now().getTime() - ms(e.fetchedAt)) / 1000);
  const maxAge = Math.max(left, Math.ceil((p.retryMs + (p.oldMs ?? 0)) / 1000));
  if (deps.spent) deps.spent.n++;
  try {
    await deps.cache.put(key, new Response(JSON.stringify(e), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${maxAge}` } }));
  } catch (err) { skip(err); }
}

const loading = <T>(e: Entry<T> | null, now: number) => !!e && now - ms(e.loadingAt) < LOADING_MS;
const usable = <T>(e: Entry<T> | null, p: Policy<T>, now: number): e is Entry<T> & { value: T } => !!e && e.value !== null && now - ms(e.fetchedAt) < p.keepS * 1000;
const failedParts = <T>(value: T | null, p: Policy<T>) => (value === null ? Infinity : p.part?.(value).failed ?? 0);
/** No need to ask: fresh, or it failed less than `retryMs` ago (a partly failed copy without `failedAt` is from before this module kept it). */
const settled = <T>(e: Entry<T>, p: Policy<T>, now: number) => {
  const failedAt = e.failedAt ?? (failedParts(e.value, p) ? e.fetchedAt : '');
  return failedAt ? now - ms(failedAt) < p.retryMs : now - ms(e.fetchedAt) < p.freshMs;
};
const result = <T>(e: Entry<T>, p: Policy<T>, now: number): Cached<T> =>
  usable(e, p, now) ? { value: e.value, fetchedAt: e.fetchedAt, stale: !!e.stale } : { value: null, fetchedAt: '', stale: true };

/**
 * The value under `key`: the cached copy while fresh, else `load(last, retry)`. `load` gets the last good value (to
 * fill gaps in a partial answer) and whether the last load failed; it returns null when it got nothing at all (an
 * empty list is an answer, not a failure). After a failure it isn't called again for `retryMs`.
 * A copy just past fresh, or kept through a failure of the last few minutes, is returned at once and refreshed after
 * the response. One with nothing to show for a failed part never is: that visitor waits for the retry. During a `busy`
 * load, visitors with no copy to be shown wait for it, and never start a second one: past the last look they get the
 * last copy, marked stale.
 */
export async function cached<T>(deps: Deps, key: string, policy: Policy<T>, load: (last: T | null, retry: boolean) => Promise<T | null>): Promise<Cached<T>> {
  let now = deps.now().getTime();
  let e = await read<T>(deps, key);
  if (e && settled(e, policy, now)) return result(e, policy, now);

  const old = policy.oldMs ?? 0;
  if (deps.waitUntil && usable(e, policy, now) && !policy.part?.(e.value).blank
    && (now - ms(e.fetchedAt) < policy.freshMs + old || now - ms(e.failedAt) < policy.retryMs + old)) {
    if (!loading(e, now)) deps.waitUntil(reload(deps, key, policy, load, e).catch(skip));
    return result(e, policy, now);
  }

  if (policy.busy && loading(e, now)) {
    const until = now + MAX_WAIT_MS;
    for (const look of LOOKS_MS) {
      const left = ms(e!.loadingAt) + look - now;
      if (left <= 0) continue;
      if (now + left > until) break;
      await new Promise((r) => setTimeout(r, left));
      now = deps.now().getTime();
      e = await read<T>(deps, key) ?? e;
      if (settled(e!, policy, now)) return result(e!, policy, now);
    }
    return { ...result(e!, policy, now), stale: true };
  }
  const job = reload(deps, key, policy, load, e);
  if (policy.busy) deps.waitUntil?.(job); // others may be waiting for it: finish even if this visitor leaves
  return job;
}

/** Load and store: the new value, or the last copy with a note of the failure. `e`: the entry this started from. */
async function reload<T>(deps: Deps, key: string, policy: Policy<T>, load: (last: T | null, retry: boolean) => Promise<T | null>, e: Entry<T> | null): Promise<Cached<T>> {
  const now = deps.now().getTime(), at = new Date(now).toISOString();
  const last = usable(e, policy, now) ? e : null;
  if (policy.busy) await write(deps, key, policy, { ...(e ?? { value: null, fetchedAt: '' }), loadingAt: at });
  const value = await load(last?.value ?? null, !!e?.failedAt);
  const part = value === null ? undefined : policy.part?.(value);
  const failed = failedParts(value, policy);
  let entry: Entry<T>;
  if (value !== null) entry = { value, fetchedAt: part?.fetchedAt ?? at, ...(failed ? { failedAt: at } : {}) };
  else entry = { value: last?.value ?? null, fetchedAt: last?.fetchedAt ?? '', failedAt: at, stale: true };
  if (failed) {
    // Another visitor's load may have done better meanwhile: a failure never replaces it.
    const other = await read<T>(deps, key);
    if (usable(other, policy, now) && !other.stale) {
      const parts = failedParts(other.value, policy);
      const changed = other.fetchedAt > (e?.fetchedAt ?? '') || parts < failedParts(e?.value ?? null, policy) || (!!e?.stale);
      if (changed && parts <= failed) return result(other, policy, now);
    }
  }
  await write(deps, key, policy, entry);
  return result(entry, policy, now);
}

/** The cached copy under `key`, and whether it needs no asking again; null if none. Never loads. One cache read. */
export async function peek<T>(deps: Deps, key: string, policy: Policy<T>): Promise<(Cached<T> & { value: T; settled: boolean }) | null> {
  const now = deps.now().getTime();
  const e = await read<T>(deps, key);
  return usable(e, policy, now) ? { value: e.value, fetchedAt: e.fetchedAt, stale: !!e.stale, settled: settled(e, policy, now) } : null;
}
