// The provider registry: providers other than Edinburgh Leisure, each declaring itself (provider.ts). Each picks
// how its data stays fresh (docs/adr/0001):
// - live spaces, cached 10 minutes and refreshed when someone looks (live.ts): the ski slope's timetable (snow.ts),
//   Oriam's classes (oriam.ts), AquaDash at the Royal Commonwealth Pool (aquadash.ts)
// - slow or heavy data, fetched by the daily cron into D1: ski courses (snow.ts), the Climbing Hangar's week (hangar.ts),
//   Alien Rock's events (bookwhen.ts), climbing sessions at EICA Ratho (eica.ts), Craiglockhart's golf simulator
//   and pickleball courses (craiglockhart.ts)
//   and, a page per show, theatres, cinemas and museums (sites.ts; stage.ts, museums.ts)
// - a weekly snapshot in the repo, for pages too heavy for the Worker: Eden Rock's classes (eden.ts)
// - opening hours only, hand-kept: hours.ts
// - weekly sessions published only as a web page, hand-kept: teams.ts, softplay.ts
import { CHIP_CATS, NOT_IN_ALL, type What } from '../activities';
import type { Lesson } from '../coaching';
import type { Deps } from '../data';
import { londonDate } from '../time';
import type { Slot, Venue } from '../types';
import { venueBySlug } from '../venues';
import { AQUADASH } from './aquadash';
import { ALIEN } from './bookwhen';
import { CRAIGLOCKHART, pickleballLessons } from './craiglockhart';
import { EDEN } from './eden';
import { EICA } from './eica';
import { HANGAR } from './hangar';
import { HOURS, hoursOn } from './hours';
import { MUSEUMS, type Exhibition } from './museums';
import { ORIAM } from './oriam';
import type { DailyRefresh, Provider } from './provider';
import type { RollerSession } from './roller';
import { SNOW, SNOW_COURSES, upcomingCourses } from './snow';
import { SOFT_PLAY } from './softplay';
import { STAGE } from './stage';
import { TEAM_SPORTS } from './teams';

/** Every registered provider, in the order their out-of-date venues are listed. */
export const PROVIDERS: Provider[] = [SNOW, ORIAM, AQUADASH, HANGAR, ALIEN, EICA, CRAIGLOCKHART, EDEN, TEAM_SPORTS, SOFT_PLAY, ...STAGE, ...MUSEUMS];

const STALE_MS = 48 * 3600_000; // daily data not refreshed for two days: say it may be out of date
const DAILY_READ = 1;           // every daily row a page needs comes in one database read

/** What the daily cron refreshes: registered providers' rows, and ski courses for /lessons. */
const JOBS: DailyRefresh<unknown>[] = [...PROVIDERS.flatMap((p) => p.daily ?? []), SNOW_COURSES];
const ROWS = JOBS.map((j) => j.row);

interface Daily { fetchedAt: string; body: unknown }

/**
 * The rows the cron stored, in one database read; only the rows asked for are parsed.
 * Missing ones are left out: no database (tests), never stored yet, or any error.
 */
async function readDaily(db: D1Database | undefined, names: string[]): Promise<Record<string, Daily>> {
  if (!db || !names.length) return {};
  try {
    const { results } = await db.prepare(`SELECT name, fetched_at, body FROM daily WHERE name IN (${names.map((_, i) => `?${i + 1}`).join(', ')})`)
      .bind(...names).all<{ name: string; fetched_at: string; body: string }>();
    return Object.fromEntries(results.map((r) => [r.name, { fetchedAt: r.fetched_at, body: JSON.parse(r.body) }]));
  } catch (e) {
    console.warn(`elfe: daily ${names.join(', ')} data unreadable`, e);
    return {};
  }
}

const writeDaily = (db: D1Database, name: string, body: unknown, at: Date) =>
  db.prepare('INSERT INTO daily (name, fetched_at, body) VALUES (?1, ?2, ?3) ON CONFLICT (name) DO UPDATE SET fetched_at = ?2, body = ?3')
    .bind(name, at.toISOString(), JSON.stringify(body)).run();

/** Which rows each cron (wrangler.jsonc) refreshes. */
export const CRON_SOURCES: Record<string, string[]> = {};
for (const j of JOBS) (CRON_SOURCES[j.cron] ??= []).push(j.row);

/** Reads a row's fresh data, or one part of it; null on any failure. */
export type ReadRow = (row: string, part: number) => Promise<unknown>;
/** From wherever this runs. elfe-daily does it near London, a call each, so every row has its own free-plan limits. */
export const readRow = (deps: Deps): ReadRow => async (row, part) => JOBS.find((j) => j.row === row)?.refresh(deps, part) ?? null;

/**
 * The daily cron: refetch the slow providers and store what parsed. A failure keeps the last good copy, and
 * one provider failing doesn't stop the others.
 */
export async function refreshDaily(deps: Deps, only: string[] = JOBS.map((j) => j.row), read = readRow(deps)): Promise<Record<string, 'ok' | 'failed'>> {
  const db = deps.db;
  if (!db) return {};
  const now = deps.now();
  return Object.fromEntries(await Promise.all(JOBS.filter((x) => only.includes(x.row)).map(async ({ row, parts }) => {
    try {
      let body = await read(row, 0);
      for (let p = 1; p < (parts ?? 1) && body !== null; p++) { // the same site: one after the other
        const more = await read(row, p);
        body = more === null ? null : [...(body as unknown[]), ...(more as unknown[])];
      }
      if (body === null || (parts && !(body as unknown[]).length)) throw new Error('nothing read');
      await writeDaily(db, row, body, now);
      return [row, 'ok'] as const;
    } catch (e) {
      console.warn(`elfe: daily refresh of ${row} failed; keeping the last good copy`, e);
      return [row, 'failed'] as const;
    }
  })));
}

/** Worst-case subrequests of reading each row, which elfe-daily does in a call of its own. */
export const dailyCosts = (): Record<string, number> => Object.fromEntries(JOBS.map((j) => [j.row, j.cost]));

/** When each daily row was last stored (ISO, or null if never), for the smoke check. One small read. */
export async function dailyAges(db: D1Database): Promise<Record<string, string | null>> {
  const { results } = await db.prepare('SELECT name, fetched_at FROM daily').all<{ name: string; fetched_at: string }>();
  const at = new Map(results.map((r) => [r.name, r.fetched_at]));
  return Object.fromEntries(ROWS.map((r) => [r, at.get(r) ?? null]));
}

const inAll = (w: What) => !NOT_IN_ALL.has(CHIP_CATS[w]);

/** The providers a view needs: those serving one of its Activities (none picked: any that "All" includes, and with `kids` those with family sessions) at one of its venues (any, if none). */
export const providersFor = (what: What[], venues: Venue[], kids = false): Provider[] =>
  PROVIDERS.filter((p) => (what.length ? p.activities.some((a) => what.includes(a)) : !p.activities.length || p.activities.some(inAll) || (kids && p.kids)) && (!venues.length || venues.some((v) => p.venues.includes(v.slug))));

/** Worst-case subrequests a page load spends on these providers: their own, plus one shared read if any is daily. */
export const providersCost = (ps: Provider[]) => ps.reduce((n, p) => n + p.cost, 0) + (ps.some((p) => p.daily) ? DAILY_READ : 0);

/** What they spend on top for each day shown. */
export const providersDayCost = (ps: Provider[]) => ps.reduce((n, p) => n + (p.dayCost ?? 0), 0);

/** The registered providers of a venue: its own, or those adding sessions to an Edinburgh Leisure venue. */
export const providersOf = (v: Venue) => PROVIDERS.filter((p) => p.venues.includes(v.slug));

/** The one Activity a venue is for, when "All" leaves it out: golf courses, theatres, cinemas, museums (events; exhibitions too: activitiesAt). */
export const onlyFor = (v: Venue): What | undefined => (v.golf ? 'golf' : v.provider && providersOf(v).every((p) => p.activities.every((a) => !inAll(a))) ? providersOf(v)[0]?.activities[0] : undefined);
/** Every Activity such a venue has: what its own page opens on. */
export const activitiesAt = (v: Venue): What[] => { const only = onlyFor(v); return !only ? [] : v.golf ? [only] : [...new Set(providersOf(v).flatMap((p) => p.activities))]; };

/**
 * These providers' sessions for each date, and the venues whose data may be out of date: a provider's own say,
 * or its daily row over 48 h old. Their daily rows come in one database read.
 */
export async function providerDays(dates: string[], deps: Deps, providers: Provider[] = PROVIDERS): Promise<Map<string, { slots: Slot[]; exhibitions: Exhibition[]; staleVenues: number[]; staleProviders: string[]; date: string; fetchedAt: string }>> {
  const rows = await readDaily(deps.db, providers.flatMap((p) => (p.daily ? [p.daily.row] : [])));
  const now = deps.now().getTime();
  const results = await Promise.all(providers.map(async (p) => {
    const row = p.daily && rows[p.daily.row];
    const r = await p.sessions(dates, deps, row?.body);
    const old = !!p.daily && !!deps.db && (!row || now - Date.parse(row.fetchedAt) > STALE_MS);
    const vs = r.stale || old ? p.venues.map((s) => venueBySlug(s)!) : [];
    // at an Edinburgh Leisure venue only the provider is out of date, not the venue
    return { slots: r.slots, exhibitions: r.exhibitions ?? [], fetchedAt: r.fetchedAt ?? row?.fetchedAt ?? '', staleVenues: vs.filter((v) => v.provider).map((v) => v.postId), staleProviders: vs.some((v) => !v.provider) ? [p.name] : [] };
  }));
  const staleVenues = results.flatMap((r) => r.staleVenues), staleProviders = results.flatMap((r) => r.staleProviders);
  const fetchedAt = results.map((r) => r.fetchedAt).filter(Boolean).sort()[0] ?? ''; // the oldest
  // Weekly patterns don't know holidays: a venue whose hand-kept hours say it's shut that day has no sessions.
  // Not for hours with a label (Ratho's climbing, the slope's open practice): the rest of the venue may be open.
  const shut = (date: string) => new Set(HOURS.filter((h) => !h.label && !hoursOn(h, date).length).map((h) => venueBySlug(h.slug)!.postId));
  return new Map(dates.map((date) => {
    const closed = shut(date);
    const slots = results.flatMap((r) => r.slots).filter((s) => londonDate(new Date(s.start)) === date && !closed.has(s.venueId));
    const exhibitions = results.flatMap((r) => r.exhibitions).filter((e) => e.from <= date && date <= e.until);
    return [date, { date, fetchedAt, slots, exhibitions, staleVenues, staleProviders }];
  }));
}

/** Ski, snowboard and pickleball courses for /lessons, from the daily copies. */
export async function otherLessons(deps: Deps): Promise<Lesson[]> {
  const { snowCourses, craiglockhart } = await readDaily(deps.db, [SNOW_COURSES.row, 'craiglockhart']);
  const today = londonDate(deps.now());
  return [
    ...upcomingCourses((snowCourses?.body as Lesson[] | undefined) ?? [], today),
    ...pickleballLessons((craiglockhart?.body as RollerSession[] | undefined) ?? [], today),
  ];
}
