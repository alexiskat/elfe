// Providers other than Edinburgh Leisure. Each picks how its data stays fresh (docs/adr/0001):
// - live spaces, cached 10 minutes and refreshed when someone looks: the ski slope's timetable (snow.ts)
// - slow or heavy data, fetched by the daily cron into D1: ski courses (snow.ts), the Climbing Hangar's week (hangar.ts)
// - opening hours only, hand-kept: hours.ts
import type { Lesson } from '../coaching';
import { TIMEOUT_MS, UA, type Deps } from '../data';
import { londonDate } from '../time';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import { hangarSlots, HANGAR_URL, parseHangar, type WeeklySession } from './hangar';
import { fetchCourses, snowSlots, upcomingCourses } from './snow';

const STALE_MS = 48 * 3600_000; // daily data not refreshed for two days: say it may be out of date

interface Daily<T> { fetchedAt: string; body: T }
type Store = { hangar: WeeklySession[]; snowCourses: Lesson[] };

/** One source the cron stored, in one database read; only that row is parsed. undefined without a database (tests) or on any error. */
export async function readDaily<K extends keyof Store>(db: D1Database | undefined, name: K): Promise<Daily<Store[K]> | undefined> {
  if (!db) return undefined;
  try {
    const r = await db.prepare('SELECT fetched_at, body FROM daily WHERE name = ?1').bind(name).first<{ fetched_at: string; body: string }>();
    return r ? { fetchedAt: r.fetched_at, body: JSON.parse(r.body) } : undefined;
  } catch (e) {
    console.warn(`elfe: daily ${name} data unreadable`, e);
    return undefined;
  }
}

const writeDaily = (db: D1Database, name: keyof Store, body: unknown, at: Date) =>
  db.prepare('INSERT INTO daily (name, fetched_at, body) VALUES (?1, ?2, ?3) ON CONFLICT (name) DO UPDATE SET fetched_at = ?2, body = ?3')
    .bind(name, at.toISOString(), JSON.stringify(body)).run();

async function page(deps: Deps, url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS * 2);
  try {
    const res = await deps.fetch(url, { headers: UA, signal: ctrl.signal });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The daily cron: refetch the slow providers and store what parsed. A failure keeps the last good copy, and
 * one provider failing doesn't stop the other. ~24 subrequests (1 Hangar page, 1 + ~22 for ski courses).
 */
export async function refreshDaily(deps: Deps): Promise<Record<string, 'ok' | 'failed'>> {
  if (!deps.db) return {};
  const now = deps.now();
  const hangar = async () => {
    const html = await page(deps, HANGAR_URL);
    const week = html ? parseHangar(html) : null;
    if (!week?.length) return 'failed';
    await writeDaily(deps.db!, 'hangar', week, now);
    return 'ok';
  };
  const courses = async () => {
    const list = await fetchCourses(deps);
    if (!list?.length) return 'failed';
    await writeDaily(deps.db!, 'snowCourses', list, now);
    return 'ok';
  };
  const out = { hangar: await hangar(), snowCourses: await courses() } as const;
  for (const [k, v] of Object.entries(out)) if (v === 'failed') console.warn(`elfe: daily refresh of ${k} failed; keeping the last good copy`);
  return out;
}

const stale = (d: Daily<unknown> | undefined, now: Date) => !d || now.getTime() - Date.parse(d.fetchedAt) > STALE_MS;

/**
 * Other providers' sessions for each date, and the venues whose data may be out of date. One cache read plus at
 * most 3 fetches/writes for the ski slope, and one database read: OTHERS_COST in view.ts.
 */
export async function otherDays(dates: string[], deps: Deps): Promise<Map<string, { slots: Slot[]; staleVenues: number[] }>> {
  const [snow, hangar] = await Promise.all([snowSlots(deps), readDaily(deps.db, 'hangar')]);
  const now = deps.now();
  const staleVenues = [
    ...(snow.stale ? [venueBySlug('midlothian-snowsports-centre')!.postId] : []),
    ...(deps.db && stale(hangar, now) ? [venueBySlug('climbing-hangar-edinburgh')!.postId] : []),
  ];
  return new Map(dates.map((date) => [date, {
    slots: [...snow.slots.filter((s) => londonDate(new Date(s.start)) === date), ...hangarSlots(hangar?.body ?? [], date)],
    staleVenues,
  }]));
}

/** Ski and snowboard courses for /lessons, from the daily copy. */
export async function otherLessons(deps: Deps): Promise<Lesson[]> {
  const courses = await readDaily(deps.db, 'snowCourses');
  return upcomingCourses(courses?.body ?? [], londonDate(deps.now()));
}
