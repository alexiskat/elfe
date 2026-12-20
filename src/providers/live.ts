// A provider's live timetable (spaces change by the minute), cached like Edinburgh Leisure's: fresh for 10 minutes;
// after a failure the last good copy (up to a day old) is served as stale, and they're asked again after a minute.
// Costs a cache read, then the provider's fetches and a cache write only when the copy is older than 10 minutes.
import { readCache, writeCache, type Deps } from '../data';
import type { Slot } from '../types';

const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const KEEP_S = 24 * 3600;
type Cached = { fetchedAt: string; slots: Slot[]; failedAt?: string };

/** `load` returns the provider's sessions, or null when it couldn't get them. */
export async function liveSlots(deps: Deps, key: string, load: () => Promise<Slot[] | null>): Promise<{ slots: Slot[]; stale: boolean }> {
  const now = deps.now();
  const cached = await readCache<Cached>(deps.cache, key);
  if (cached?.fetchedAt && now.getTime() - Date.parse(cached.fetchedAt) < FRESH_MS) return { slots: cached.slots, stale: false };
  if (cached?.failedAt && now.getTime() - Date.parse(cached.failedAt) < RETRY_MS) return { slots: cached.slots, stale: true };
  const slots = await load();
  if (slots) {
    await writeCache(deps.cache, key, { fetchedAt: now.toISOString(), slots } satisfies Cached, KEEP_S);
    return { slots, stale: false };
  }
  const kept = cached?.fetchedAt && now.getTime() - Date.parse(cached.fetchedAt) < KEEP_S * 1000 ? cached.slots : [];
  await writeCache(deps.cache, key, { fetchedAt: cached?.fetchedAt ?? '', slots: kept, failedAt: now.toISOString() } satisfies Cached, KEEP_S);
  return { slots: kept, stale: true };
}
