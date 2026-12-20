// Providers other than Edinburgh Leisure. Each picks how its data stays fresh (docs/adr/0001):
// - live spaces, cached 10 minutes and refreshed when someone looks (live.ts): the ski slope's timetable (snow.ts),
//   Oriam's classes (oriam.ts)
// - slow or heavy data, fetched by the daily cron into D1: ski courses (snow.ts), the Climbing Hangar's week (hangar.ts),
//   Alien Rock's events (bookwhen.ts)
// - a weekly snapshot in the repo, for pages too heavy for the Worker: Eden Rock's classes (eden.ts)
// - opening hours only, hand-kept: hours.ts
// - weekly team sessions published only as a web page, hand-kept: teams.ts
import type { Lesson } from '../coaching';
import { TIMEOUT_MS, UA, type Deps } from '../data';
import { addDays, londonDate } from '../time';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import { BOOKWHEN, bookwhenSlots, parseAgenda, parseEvent, type BookwhenEvent } from './bookwhen';
import { edenSlots } from './eden';
import { hangarSlots, HANGAR_URL, parseHangar, type WeeklySession } from './hangar';
import { HOURS, hoursOn } from './hours';
import { oriamSlots } from './oriam';
import { teamSlots } from './teams';
import { fetchCourses, snowSlots, upcomingCourses } from './snow';

const STALE_MS = 48 * 3600_000; // daily data not refreshed for two days: say it may be out of date

interface Daily<T> { fetchedAt: string; body: T }
type Store = { hangar: WeeklySession[]; snowCourses: Lesson[]; alien: BookwhenEvent[] };

/**
 * The sources the cron stored, in one database read; only the rows asked for are parsed.
 * Missing ones are left out: no database (tests), never stored yet, or any error.
 */
export async function readDaily<K extends keyof Store>(db: D1Database | undefined, names: K[]): Promise<{ [k in K]?: Daily<Store[k]> }> {
  if (!db) return {};
  try {
    const { results } = await db.prepare(`SELECT name, fetched_at, body FROM daily WHERE name IN (${names.map((_, i) => `?${i + 1}`).join(', ')})`)
      .bind(...names).all<{ name: K; fetched_at: string; body: string }>();
    return Object.fromEntries(results.map((r) => [r.name, { fetchedAt: r.fetched_at, body: JSON.parse(r.body) }])) as { [k in K]?: Daily<Store[k]> };
  } catch (e) {
    console.warn(`elfe: daily ${names.join(', ')} data unreadable`, e);
    return {};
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

const MAX_EVENTS = 12; // event pages read per run: the next 8 days rarely have more than a handful

/** Alien Rock's events of the next 8 days: the agenda, then each event's page. null on any failure. */
async function fetchAlien(deps: Deps): Promise<BookwhenEvent[] | null> {
  const agenda = await page(deps, BOOKWHEN);
  const list = agenda ? parseAgenda(agenda) : null;
  if (!list) return null;
  const today = londonDate(deps.now()), last = addDays(today, 8);
  const out: BookwhenEvent[] = [];
  const soon = list.filter((x) => x.date >= today && x.date <= last);
  // shortcut: past 12 events in 8 days the latest are dropped without a stale warning; they post ~4 a term
  if (soon.length > MAX_EVENTS) console.warn(`elfe: Alien Rock has ${soon.length} events this week; reading ${MAX_EVENTS}`);
  for (const e of soon.slice(0, MAX_EVENTS)) {
    const html = await page(deps, `${BOOKWHEN}/e/${e.code}`);
    const more = html ? parseEvent(html) : null;
    if (!more) return null;
    out.push({ ...e, ...more });
  }
  return out;
}

/** Which sources each cron (wrangler.jsonc) refreshes: two runs, so each stays well inside the free plan's CPU and subrequest limits. */
export const CRON_SOURCES: Record<string, (keyof Store)[]> = { '0 5 * * *': ['hangar', 'alien'], '30 5 * * *': ['snowCourses'] };

/**
 * The daily cron: refetch the slow providers and store what parsed. A failure keeps the last good copy, and
 * one provider failing doesn't stop the others. Subrequests: Hangar 1 + Alien Rock 1 + ≤12 + 2 writes in one
 * run; ski courses 1 + ≤30 (~22 today) + 1 write in the other.
 */
export async function refreshDaily(deps: Deps, only: (keyof Store)[] = ['hangar', 'snowCourses', 'alien']): Promise<Record<string, 'ok' | 'failed'>> {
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
  const alien = async () => {
    const list = await fetchAlien(deps);
    if (!list) return 'failed';
    await writeDaily(deps.db!, 'alien', list, now); // [] is a real answer: no events this week
    return 'ok';
  };
  const run = { hangar, snowCourses: courses, alien };
  const out: Record<string, 'ok' | 'failed'> = {};
  for (const k of only) out[k] = await run[k]();
  for (const [k, v] of Object.entries(out)) if (v === 'failed') console.warn(`elfe: daily refresh of ${k} failed; keeping the last good copy`);
  return out;
}

/** When each daily source was last stored (ISO), for the smoke check: never-stored sources are missing. One small read. */
export async function dailyAges(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT name, fetched_at FROM daily').all<{ name: string; fetched_at: string }>();
  return Object.fromEntries(results.map((r) => [r.name, r.fetched_at]));
}

const stale = (d: Daily<unknown> | undefined, now: Date) => !d || now.getTime() - Date.parse(d.fetchedAt) > STALE_MS;

/**
 * Other providers' sessions for each date, and the venues whose data may be out of date. Live timetables: the ski
 * slope (cache read, 2 fetches, cache write) and Oriam (cache read, 3 fetches, cache write); one database read: OTHERS_COST in view.ts.
 */
export async function otherDays(dates: string[], deps: Deps): Promise<Map<string, { slots: Slot[]; staleVenues: number[] }>> {
  const [snow, oriam, { hangar, alien }] = await Promise.all([snowSlots(deps), oriamSlots(deps), readDaily(deps.db, ['hangar', 'alien'])]);
  const now = deps.now();
  const staleVenues = [
    ...(snow.stale ? [venueBySlug('midlothian-snowsports-centre')!.postId] : []),
    ...(oriam.stale ? [venueBySlug('oriam')!.postId] : []),
    ...(deps.db && stale(hangar, now) ? [venueBySlug('climbing-hangar-edinburgh')!.postId] : []),
    ...(deps.db && stale(alien, now) ? [venueBySlug('alien-rock')!.postId, venueBySlug('alien-bloc')!.postId] : []),
  ];
  // Weekly patterns don't know holidays: a venue whose hand-kept hours say it's shut that day has no sessions.
  // Not for hours with a label (Ratho's climbing, the slope's open practice): the rest of the venue may be open.
  const shut = (date: string) => new Set(HOURS.filter((h) => !h.label && !hoursOn(h, date).length).map((h) => venueBySlug(h.slug)!.postId));
  return new Map(dates.map((date) => {
    const closed = shut(date);
    const slots = [
      ...[...snow.slots, ...oriam.slots].filter((s) => londonDate(new Date(s.start)) === date),
      ...hangarSlots(hangar?.body ?? [], date),
      ...bookwhenSlots(alien?.body ?? [], date),
      ...edenSlots(date),
      ...teamSlots(date),
    ];
    return [date, { slots: slots.filter((s) => !closed.has(s.venueId)), staleVenues }];
  }));
}

/** Ski and snowboard courses for /lessons, from the daily copy. */
export async function otherLessons(deps: Deps): Promise<Lesson[]> {
  const { snowCourses } = await readDaily(deps.db, ['snowCourses']);
  return upcomingCourses(snowCourses?.body ?? [], londonDate(deps.now()));
}
