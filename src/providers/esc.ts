// Edinburgh Sports Club's group padel courses, for /lessons. Their coaching is listed through ClubSpark (the LTA's
// club system), whose search answers public JSON: one POST, every course the club lists (~45). No login.
// Fetched daily by the cron, like the ski courses: courses run for weeks, so a day-old copy is fine.
// Group courses only: one-to-one lessons are booked with a named coach. Coach names (`leader`, or "… with <name>" in
// a title) are never read, stored or shown.
import type { Lesson } from '../coaching';
import type { Deps } from '../data';
import { TIMEOUT_MS, UA } from '../upstream';
import { formatDay, londonDate } from '../time';
import type { DailyRefresh } from './provider';

const SEARCH = 'https://prd-lta-kube.clubspark.pro/unified-search-api/api/Search/classic-coaching/Query';
const CLUB = '8bba30a1-dd4a-4fdb-92cb-3af8e1ac860b'; // Edinburgh Sports Club's ClubSpark id
const SITE = 'https://clubspark.lta.org.uk/EdinburghSportsClub/Coaching';
export const ESC_PROVIDER = 'Edinburgh Sports Club';
const MAX_RESULTS = 200; // 44 in Dec 2026, all in one answer

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** "Padel Juniors with <coach>" → "Padel Juniors": a name never reaches the page. */
export const courseName = (s: string) => s.replace(/\s+with\s+.*$/i, '').trim();
/** Their age range; with none, the title says it ("Junior Padel…", "(6-9 yrs)"), else it's an adult course. */
const ageOf = (min: number | null, max: number | null, name: string): Lesson['age'] =>
  min === null && max === null ? (/junior|kids|child|\byrs\b|years/i.test(name) ? 'junior' : 'adult')
    : min !== null && min >= 18 ? 'adult' : max !== null && max < 5 ? 'under5' : 'junior';

/** Their search answer → group padel courses. Untrusted: a malformed row is skipped. */
export function normaliseEsc(raw: unknown): Lesson[] {
  const rows = raw && typeof raw === 'object' && Array.isArray((raw as { searchResults?: unknown }).searchResults)
    ? (raw as { searchResults: { item?: Record<string, unknown> }[] }).searchResults : [];
  const out: Lesson[] = [];
  for (const r of rows) {
    const c = r?.item;
    if (!c || typeof c !== 'object') continue;
    const type = (c.courseType as { name?: unknown } | null)?.name;
    const activities = Array.isArray(c.activities) ? c.activities.map((a) => str((a as { name?: unknown })?.name)) : [];
    const name = courseName(str(c.name));
    if (type !== 'Course' || !(activities.includes('Padel') || /padel/i.test(name))) continue; // group padel courses only
    const id = str(c.id), next = str(c.nextDateTime), start = str(c.startTime), end = str(c.endTime);
    const at = new Date(next);
    if (!UUID.test(id) || !name || !HHMM.test(start) || !HHMM.test(end) || Number.isNaN(at.getTime())) continue;
    const date = londonDate(at);
    const total = num(c.maximumAttendeeCapacity), left = num(c.remainingAttendeeCapacity), sessions = num(c.remainingNumberOfSessions);
    const age = c.ageRange as { minValue?: unknown; maxValue?: unknown } | null;
    const geo = ((c.location as { geo?: unknown } | null)?.geo ?? {}) as { latitude?: unknown; longitude?: unknown };
    out.push({
      id: -(1e10 + parseInt(id.slice(0, 8), 16)), // negative and past the ski courses' ids: never an Edinburgh Leisure class id
      name, sport: 'padel', age: ageOf(num(age?.minValue), num(age?.maxValue), name), asn: false,
      venue: ESC_PROVIDER, venueSlug: null, lat: num(geo.latitude), lng: num(geo.longitude),
      day: new Date(date + 'T00:00:00Z').getUTCDay(), start, end,
      spaces: total ? left : null,
      provider: ESC_PROVIDER, book: `${SITE}/Book/${id}`, about: SITE,
      starts: date,
      note: sessions ? `${sessions} ${sessions === 1 ? 'session' : 'sessions'} from ${formatDay(date)}` : undefined,
    });
  }
  return out;
}

/** Every group padel course, for the daily cron. null on any failure, so the last good copy stays. One fetch. */
export async function fetchEsc(deps: Deps): Promise<Lesson[] | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const body = { options: { size: MAX_RESULTS, from: 0, sortKey: 'date' }, filters: [{ key: 'organisation-id', operator: 'Or', items: [{ value: CLUB }] }] };
  try {
    const res = await deps.fetch(SEARCH, { method: 'POST', headers: { ...UA, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!res.ok) { console.warn(`elfe: upstream failed: HTTP ${res.status}: ${SEARCH}`); return null; }
    return normaliseEsc(await res.json());
  } catch (e) {
    console.warn(`elfe: upstream failed: ${ctrl.signal.aborted ? 'timeout' : e instanceof SyntaxError ? 'not JSON' : 'network'}: ${SEARCH}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const ESC_COURSES: DailyRefresh<Lesson[]> = {
  row: 'escCourses', cron: '0 5 * * *', cost: 1 + 1, // the search, the write
  refresh: async (deps) => { const list = await fetchEsc(deps); return list?.length ? list : null; },
};
