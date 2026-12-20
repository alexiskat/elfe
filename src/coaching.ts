// Lessons & coaching: Edinburgh Leisure's termly coaching classes (swimming lessons, gymnastics, tennis…).
// They come from their coaching booking system (Course Pro "HomePortal"), not the timetable: one public
// request lists every class with its weekday, time and spaces. Classes repeat weekly for a term.
import { getJson, readCache, writeCache, type Deps } from './data';
import { venues } from './venues';

const API = 'https://edinburghleisure.coursepro.co.uk/api/booking/all-classes';
const KEY = 'https://elfe.cc/_coaching';
const FRESH_MS = 5 * 60_000; // spaces change as people enrol
const RETRY_MS = 60_000;     // after a failure, wait this long before asking their system again
const KEEP_S = 24 * 3600;     // serve the last good copy for a day if their system is down

export const COACHING = 'https://www.edinburghleisure.co.uk/coaching-activities/';
export const BOOK_URL = 'https://edinburghleisure.courseprogress.co.uk/login'; // where their own "Book a Coaching Class" goes

export type Age = 'under5' | 'junior' | 'adult';
export interface Lesson {
  id: number;
  name: string;            // the class, e.g. "Swim Skills 1+" or "Swim Baby (0 - 12mths)"
  sport: string;           // slug from SPORTS, e.g. "swimming"
  age: Age;
  asn: boolean;            // for children with additional support needs
  venue: string;           // their centre name
  venueSlug: string | null; // elfe venue page, when the centre is one of ours
  lat: number | null;
  lng: number | null;
  day: number;             // 0 = Sunday … 6 = Saturday, as their system counts
  start: string;           // "HH:MM", local time
  end: string;
  spaces: number | null;   // spaces left; 0 or less = full (waiting list); null = class size unknown
  // Other providers' courses (src/providers): no Course Pro booking, no Edinburgh Leisure terms, so no calendar button.
  provider?: string;       // who runs it: "Midlothian Council"
  book?: string;           // their booking page
  about?: string;          // their page about these lessons
  starts?: string;         // YYYY-MM-DD, the course's next session
  note?: string;           // "4 sessions from Sun 10 Jan"
}
export interface LessonsData { fetchedAt: string; lessons: Lesson[] }

/** Their course groups (sports), with elfe's slug and Edinburgh Leisure's page about them. */
export const SPORTS: { group: string; slug: string; label: string; about: string; aboutAdult?: string }[] = [
  { group: 'Swimming', slug: 'swimming', label: 'Swimming', about: `${COACHING}swimming-for-children/`, aboutAdult: `${COACHING}adult-swim-classes/` },
  { group: 'Gymnastics', slug: 'gymnastics', label: 'Gymnastics', about: `${COACHING}gymnastics/` },
  { group: 'Tennis', slug: 'tennis', label: 'Tennis', about: `${COACHING}tennis/` },
  { group: 'Diving', slug: 'diving', label: 'Diving', about: `${COACHING}diving/` },
  { group: 'Athletics', slug: 'athletics', label: 'Athletics', about: `${COACHING}athletics/` },
  { group: 'Football', slug: 'football', label: 'Football', about: `${COACHING}football-coaching/` },
  { group: 'Trampoline', slug: 'trampoline', label: 'Trampoline', about: `${COACHING}trampoline/` },
  { group: 'Basketball', slug: 'basketball', label: 'Basketball', about: `${COACHING}basketball/` },
  { group: 'Multi Activity', slug: 'multi-activity', label: 'Multi Activity', about: `${COACHING}multi-sports/` },
  { group: 'Badminton', slug: 'badminton', label: 'Badminton', about: `${COACHING}badminton/` },
  { group: 'Dance', slug: 'dance', label: 'Dance', about: `${COACHING}dance/` },
  { group: 'Judo', slug: 'judo', label: 'Judo', about: `${COACHING}martial-arts/` },
  { group: 'Netball', slug: 'netball', label: 'Netball', about: `${COACHING}netball/` },
  // Not Edinburgh Leisure's: Midlothian Council's ski and snowboard courses at Hillend (src/providers/snow.ts).
  { group: 'Snowsports', slug: 'snowsports', label: 'Snowsports', about: 'https://www.midlothian.gov.uk/info/200281/snowsports_centre' },
];
const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** A sport they add later still shows, under its own name, linking to the coaching overview. */
export const sportOf = (group: string) => SPORTS.find((s) => s.group === group.trim()) ?? { group, slug: slugify(group), label: group.trim(), about: COACHING };
export const aboutUrl = (l: Lesson) => {
  if (l.about) return l.about;
  const s = SPORTS.find((x) => x.slug === l.sport);
  return (l.age === 'adult' && s?.aboutAdult) || s?.about || COACHING;
};

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const venueSlug = new Map(venues.map((x) => [x.name, x.slug]));

/** Their level paths say the age group: "/swim-pre-school-0-5yrs/…", "/swim-jnr-p1/…", "/swim-adult/…", "/trampolin-jnr-asn-p1/…". */
function ageOf(path: string): { age: Age; asn: boolean } {
  const group = path.split('/')[1] ?? '';
  return { age: /pre-?sch/.test(group) ? 'under5' : /adul/.test(group) ? 'adult' : 'junior', asn: /-asn/.test(group) };
}

/**
 * Their all-classes payload → lessons, sorted Monday first, then time and name. Untrusted: every field is
 * checked, and anything malformed is skipped. Teacher names and ids are dropped here and never stored.
 */
export function normaliseLessons(raw: Record<string, unknown>, fetchedAt: string): LessonsData {
  const dict = (k: string) => (raw[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k]) ? (raw[k] as Record<string, unknown>) : {});
  const centres = dict('centres'), groups = dict('courseGroups');
  const paths = new Map(Object.entries(dict('nodes')).map(([path, id]) => [id, path]));
  const lessons: Lesson[] = [];
  for (const c of Array.isArray(raw.classes) ? (raw.classes as Record<string, unknown>[]) : []) {
    if (!c || typeof c !== 'object') continue;
    const id = num(c.id), day = num(c.d), s = num(c.s), e = num(c.e), size = num(c.sz), av = num(c.av);
    const name = str(c.name).trim(), venue = str(centres[String(c.ce)]).trim(), group = str(groups[String(c.cg)]);
    if (id === null || day === null || day < 0 || day > 6 || s === null || e === null || !Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e <= s || e > 24 * 60 || !name || !venue || !group) continue;
    const level = Array.isArray(c.l) ? paths.get(c.l[0]) : undefined;
    const lat = num(c.lt), lng = num(c.ln);
    lessons.push({
      id, name, sport: sportOf(group).slug, ...ageOf(typeof level === 'string' ? level : ''),
      venue, venueSlug: venueSlug.get(venue) ?? null, lat, lng,
      day, start: hhmm(s), end: hhmm(e),
      spaces: size ? av : null, // size 0 means they haven't set one: we can't tell if it's full
    });
  }
  return { fetchedAt, lessons: sortLessons(lessons) };
}

/** Monday first, then start time, class name and venue: the order the page lists them in. */
export function sortLessons(lessons: Lesson[]): Lesson[] {
  const monFirst = (d: number) => (d + 6) % 7;
  return lessons.sort((a, b) => monFirst(a.day) - monFirst(b.day) || a.start.localeCompare(b.start) || a.name.localeCompare(b.name) || a.venue.localeCompare(b.venue));
}

/**
 * Every coaching class: from the cache when under 5 minutes old, else one request to their system.
 * Costs at most 3 subrequests (cache read, fetch, cache write), none while this isolate holds a fresh copy. If their system fails, the last good
 * copy (up to a day old) is served with stale: true; null when there's nothing at all. A failure is
 * remembered for a minute, so an outage doesn't make every visitor wait for the timeout.
 */
const parsed = new WeakMap<Cache, LessonsData>(); // the last fresh list, parsed, per isolate: skips re-reading ~340 KB of JSON each request

export async function getLessons(deps: Deps): Promise<(LessonsData & { stale: boolean }) | null> {
  const now = deps.now();
  const mem = parsed.get(deps.cache);
  if (mem && now.getTime() - Date.parse(mem.fetchedAt) < FRESH_MS) return { ...mem, stale: false };
  const cached = await readCache<LessonsData & { failedAt?: string }>(deps.cache, KEY);
  const last = cached?.fetchedAt ? { fetchedAt: cached.fetchedAt, lessons: cached.lessons } : null; // may be [] between terms
  if (last && now.getTime() - Date.parse(last.fetchedAt) < FRESH_MS) { parsed.set(deps.cache, last); return { ...last, stale: false }; }
  if (cached?.failedAt && now.getTime() - Date.parse(cached.failedAt) < RETRY_MS) return last && { ...last, stale: true };
  const raw = await getJson(deps, API);
  // a real answer, even with no classes (a break between terms), counts as fresh; only a failed or reshaped one is an outage
  const fresh = raw && Array.isArray(raw.classes) ? normaliseLessons(raw, now.toISOString()) : null;
  if (fresh && (fresh.lessons.length || !(raw!.classes as unknown[]).length)) {
    await writeCache(deps.cache, KEY, fresh, KEEP_S);
    parsed.set(deps.cache, fresh);
    return { ...fresh, stale: false };
  }
  // keep the last good copy only until it's a day old, counted from when it was fetched
  const keep = last ? KEEP_S - Math.floor((now.getTime() - Date.parse(last.fetchedAt)) / 1000) : 0;
  const kept = keep > RETRY_MS / 1000 ? last : null;
  await writeCache(deps.cache, KEY, { fetchedAt: kept?.fetchedAt ?? '', lessons: kept?.lessons ?? [], failedAt: now.toISOString() }, Math.max(keep, RETRY_MS / 1000));
  return kept && { ...kept, stale: true };
}
