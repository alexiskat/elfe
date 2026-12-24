// A provider's live timetable (spaces change by the minute), cached like Edinburgh Leisure's (cache.ts): fresh for
// 10 minutes; after a failure the last good copy (up to a day old) is served as stale, and they're asked again
// after a minute. Costs a cache read, then the provider's fetches and a cache write only when the copy is older than 10 minutes.
import { cached, type Policy } from '../cache';
import type { Deps } from '../data';
import type { Slot } from '../types';

const LIVE: Policy<Slot[]> = { freshMs: 10 * 60_000, oldMs: 5 * 60_000, retryMs: 60_000, keepS: 24 * 3600 };

/** `load` returns the provider's sessions, or null when it couldn't get them. */
export async function liveSlots(deps: Deps, key: string, load: () => Promise<Slot[] | null>): Promise<{ slots: Slot[]; stale: boolean; fetchedAt: string }> {
  const { value, stale, fetchedAt } = await cached(deps, key, LIVE, load);
  return { slots: value ?? [], stale, fetchedAt };
}
