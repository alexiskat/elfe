// Midlothian Snowsports Centre (Hillend), run by Midlothian Council. Its booking system (Legend) answers public
// JSON once a session cookie is set: one GET for the cookie, then POSTs. No login.
// - Timetable (Alpine Coaster, Tubing, Open Coaching): live spaces, so cached 10 minutes like Edinburgh Leisure's.
// - Courses (ski and snowboard lessons): ~20 pages, too many per visit, so fetched daily by the cron (index.ts).
// Instructor names come in both: never read, stored or shown.
import type { Lesson } from '../coaching';
import { readCache, TIMEOUT_MS, UA, writeCache, type Deps } from '../data';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { addDays, formatDay, londonDate } from '../time';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';

const BASE = 'https://midlothian.legendonlineservices.co.uk/enterprise';
export const SNOW_BOOK = `${BASE}/bookingscentre/membertimetable`;
const LESSONS_PAGE = 'https://www.midlothian.gov.uk/info/200281/snowsports_centre';
const LOCATION = '1923'; // "Snowsports" in their location list
export const PROVIDER = 'Midlothian Council';
const venue = () => venueBySlug('midlothian-snowsports-centre')!;

/** A session cookie for their JSON endpoints, or null. Costs one fetch. */
async function session(deps: Deps): Promise<string | null> {
  const res = await timed(deps, SNOW_BOOK, {});
  const cookies = res?.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return cookies || null;
}

async function timed(deps: Deps, url: string, init: RequestInit): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await deps.fetch(url, { ...init, headers: { ...UA, ...(init.headers as Record<string, string>) }, signal: ctrl.signal });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function post(deps: Deps, cookie: string, path: string, form: Record<string, string>): Promise<unknown> {
  const res = await timed(deps, BASE + path, {
    method: 'POST',
    headers: { cookie, 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  try { return res ? JSON.parse(await res.text()) : null; } catch { return null; }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const KIDS_MONTHS = 16 * 12;

/** Their timetable rows → sessions. Untrusted: a malformed row is skipped. */
export function normaliseSnow(raw: unknown): Slot[] {
  const rows = raw && typeof raw === 'object' && Array.isArray((raw as { Results?: unknown }).Results) ? (raw as { Results: Record<string, unknown>[] }).Results : [];
  const v = venue();
  const out: Slot[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const id = num(r.ResourceScheduleId), title = str(r.ActivityName), start = str(r.start), end = str(r.end);
    if (id === null || !title || !realLocal(start) || !realLocal(end)) continue;
    const spaces = num(r.AvailableSlots), cap = num(r.Capacity), ageEnd = num(r.AgeEnd);
    const kids = ageEnd !== null && ageEnd > 0 && ageEnd < KIDS_MONTHS;
    out.push({
      id: String(id), title, group: 'Snowsports', venueId: v.postId, venueName: v.name, room: '',
      start: londonLocalToUtcIso(start.replace('T', ' ').slice(0, 16) + ':00'),
      end: londonLocalToUtcIso(end.replace('T', ' ').slice(0, 16) + ':00'),
      spaces: spaces === null ? null : Math.max(0, spaces), capacity: cap, ...(spaces === null ? { ask: true as const } : {}), // no figure: not "Drop in"
      cats: kids ? ['snowsports', 'kids-family'] : ['snowsports'],
      book: spaces === 0 ? undefined : SNOW_BOOK, details: v.url, provider: PROVIDER, // full: no Book, as for Edinburgh Leisure's
    });
  }
  return out;
}

const KEY = 'https://elfe.cc/_snow';
const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const KEEP_S = 24 * 3600;
type Cached = { fetchedAt: string; slots: Slot[]; failedAt?: string };

/**
 * The ski slope's sessions, today and the next 7 days. Fresh for 10 minutes; after a failure the last good copy
 * (up to a day old) is served as stale, and their system is asked again after a minute. At most 4 subrequests.
 */
export async function snowSlots(deps: Deps): Promise<{ slots: Slot[]; stale: boolean }> {
  const now = deps.now();
  const cached = await readCache<Cached>(deps.cache, KEY);
  if (cached?.fetchedAt && now.getTime() - Date.parse(cached.fetchedAt) < FRESH_MS) return { slots: cached.slots, stale: false };
  if (cached?.failedAt && now.getTime() - Date.parse(cached.failedAt) < RETRY_MS) return { slots: cached.slots, stale: true };
  const today = londonDate(now);
  const cookie = await session(deps);
  const raw = cookie && await post(deps, cookie, '/Timetable/GetClassTimeTable', {
    FacilityLocationIdList: LOCATION, DateFrom: `${today}T00:00:00`, DateTo: `${addDays(today, 7)}T23:59:59`,
  });
  if (raw && typeof raw === 'object' && Array.isArray((raw as { Results?: unknown }).Results)) {
    const fresh: Cached = { fetchedAt: now.toISOString(), slots: normaliseSnow(raw) };
    await writeCache(deps.cache, KEY, fresh, KEEP_S);
    return { slots: fresh.slots, stale: false };
  }
  const kept = cached?.fetchedAt && now.getTime() - Date.parse(cached.fetchedAt) < KEEP_S * 1000 ? cached.slots : [];
  await writeCache(deps.cache, KEY, { fetchedAt: cached?.fetchedAt ?? '', slots: kept, failedAt: now.toISOString() }, KEEP_S);
  return { slots: kept, stale: true };
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const ageOf = (min: number | null, max: number | null): Lesson['age'] =>
  min !== null && min >= KIDS_MONTHS ? 'adult' : max !== null && max > 0 && max <= 60 ? 'under5' : 'junior';

/**
 * One page of their course search → lessons, with the date of its next session. A course is listed on its next
 * session's weekday and time: on other weekdays it may run at another time, which their search doesn't say.
 */
export function normaliseCourses(raw: unknown): Lesson[] {
  const rows = raw && typeof raw === 'object' && Array.isArray((raw as { Data?: unknown }).Data) ? (raw as { Data: Record<string, unknown>[] }).Data : [];
  const v = venue();
  const out: Lesson[] = [];
  for (const c of rows) {
    if (!c || typeof c !== 'object' || str(c.Location) !== 'Snowsports') continue; // their location filter lets other centres through
    const id = num(c.Id), name = str(c.Name), next = str(c.NextSessionStartDate), dur = num(c.SessionDurationMins);
    const days = Array.isArray(c.DaysOfWeek) ? c.DaysOfWeek.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    if (id === null || !name || !realLocal(next) || dur === null || dur <= 0 || !days.length) continue;
    const startMins = +next.slice(11, 13) * 60 + +next.slice(14, 16);
    const total = num(c.TotalCapacity), left = num(c.AvailableCapacity), sessions = num(c.RemainingSessions);
    out.push({
      id: -id, // negative: never the same as an Edinburgh Leisure class id
      name, sport: 'snowsports', age: ageOf(num(c.MinAgeMonths), num(c.MaxAgeMonths)), asn: false,
      venue: v.name, venueSlug: v.slug, lat: v.lat, lng: v.lng,
      day: new Date(next.slice(0, 10) + 'T00:00:00Z').getUTCDay(), start: hhmm(startMins), end: hhmm(startMins + dur),
      spaces: total ? left : null,
      provider: PROVIDER, book: SNOW_BOOK, about: LESSONS_PAGE,
      starts: next.slice(0, 10),
      note: sessions ? `${sessions} ${sessions === 1 ? 'session' : 'sessions'} from ${formatDay(next.slice(0, 10))}` : undefined,
    });
  }
  return out;
}

const PAGE = 20, MAX_PAGES = 30; // ~22 pages in Dec 2026; 30 keeps the whole daily cron under 50 subrequests (index.ts)

/** Every snowsports course, for the daily cron. null on any failure, so the last good copy stays. ~1 + 22 fetches. */
export async function fetchCourses(deps: Deps): Promise<Lesson[] | null> {
  const cookie = await session(deps);
  if (!cookie) return null;
  const out: Lesson[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const raw = await post(deps, cookie, '/sportscoursesearch', { PageSize: String(PAGE), Page: String(page), LocationIds: LOCATION });
    const data = raw && typeof raw === 'object' ? (raw as { Data?: unknown }).Data : null;
    if (!Array.isArray(data)) return null;
    out.push(...normaliseCourses(raw));
    if (data.length < PAGE) return out; // their total count is off by one: a short page is the end
  }
  return out;
}

/**
 * Courses worth showing on `today`: those whose next session is still to come, and of the same class (name, age
 * group, day, time) only the soonest, since their blocks repeat through the season.
 */
export function upcomingCourses(lessons: Lesson[], today: string): Lesson[] {
  const best = new Map<string, Lesson>();
  for (const l of lessons) {
    if (!l.starts || l.starts < today) continue;
    const k = `${l.name}|${l.age}|${l.day}|${l.start}`;
    const b = best.get(k);
    if (!b || l.starts < b.starts!) best.set(k, l);
  }
  return [...best.values()];
}
