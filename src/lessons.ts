// Lessons & coaching filters: what the visitor asked to see on /lessons, parsed from the URL.
// Classes repeat weekly for a term, so there are weekdays but no dates. The page opens on today's weekday.
import { SPORTS, type Age, type Lesson } from './coaching';
import { addDays, formatDay, londonDate, londonMinutes } from './time';
import { hour, list } from './view';

export const AGES: Age[] = ['under5', 'junior', 'adult'];
export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const; // index = Lesson.day
export const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
export const MAX_SPORTS = 3;
const MAX_LIST = 40; // levels or venues per URL: more than any real pick (Swimming has ~20 levels), so a crafted URL can't burn CPU

export interface LessonView {
  sports: string[];  // SPORTS slugs, 1 to MAX_SPORTS, in SPORTS order
  ages: Age[];       // with levels: a class matches its age group OR its level; see matcher()
  levels: string[];  // levelSlug of class names
  venues: string[];  // venueKey
  days: number[];    // 0 = Sunday … 6 = Saturday, Monday first; never empty (default today)
  from: number | null; // hour, inclusive (start time)
  to: number | null;   // hour, exclusive
  spaces: boolean;   // hide full classes (unknown ones stay: they may have room)
}

export const DEFAULT_SPORT = 'swimming';
/** Today's weekday in Edinburgh, 0 = Sunday. */
export const todayDay = (now: Date) => new Date(londonDate(now) + 'T00:00:00Z').getUTCDay();
export const defaultLessonView = (now: Date): LessonView =>
  ({ sports: [DEFAULT_SPORT], ages: [], levels: [], venues: [], days: [todayDay(now)], from: null, to: null, spaces: false });

const slug = (s: string) => s.toLowerCase().replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** "Swim Skills 1+" → "swim-skills-1-plus" (kept apart from "Swim Skills 1"). */
const slugs = new Map<string, string>(); // ~120 class names, reused across requests in this isolate
export const levelSlug = (name: string) => {
  let s = slugs.get(name);
  if (s === undefined) { if (slugs.size > 5000) slugs.clear(); slugs.set(name, (s = slug(name))); }
  return s;
};
/** elfe's venue slug, or one made from their centre name for the two that aren't elfe venues. */
export const venueKey = (l: Pick<Lesson, 'venue' | 'venueSlug'>) => l.venueSlug ?? slug(l.venue);

const SLUG = /^[a-z0-9-]{1,80}$/;
const uniq = <T>(xs: T[]) => [...new Set(xs)];

export function parseLessonView(q: URLSearchParams, now: Date): LessonView {
  const v = defaultLessonView(now);
  const sports = list(q, 'sport');
  const known = SPORTS.map((s) => s.slug).filter((s) => sports.includes(s)).slice(0, MAX_SPORTS);
  if (known.length) v.sports = known;
  v.ages = AGES.filter((a) => list(q, 'age').includes(a));
  v.levels = uniq(list(q, 'level').filter((x) => SLUG.test(x))).slice(0, MAX_LIST);
  v.venues = uniq(list(q, 'venue').filter((x) => SLUG.test(x))).slice(0, MAX_LIST);
  const days = MON_FIRST.filter((d) => list(q, 'days').includes(DAY_KEYS[d]));
  if (days.length) v.days = days;
  v.from = hour(q.get('from'));
  v.to = hour(q.get('to'));
  v.spaces = q.get('spaces') === '1';
  return v;
}

/** The shortest query that parses back to this view; "" for the default (Swimming, today). */
export function lessonQuery(v: LessonView, now: Date): string {
  const out: string[] = [];
  if (v.sports.join() !== DEFAULT_SPORT) out.push('sport=' + v.sports.join(','));
  if (v.ages.length) out.push('age=' + v.ages.join(','));
  if (v.levels.length) out.push('level=' + v.levels.join(','));
  if (v.venues.length) out.push('venue=' + v.venues.join(','));
  if (v.days.join() !== String(todayDay(now))) out.push('days=' + v.days.map((d) => DAY_KEYS[d]).join(','));
  if (v.from !== null) out.push(`from=${v.from}`);
  if (v.to !== null) out.push(`to=${v.to}`);
  if (v.spaces) out.push('spaces=1');
  return out.join('&');
}

export const lessonPath = (v: LessonView, now: Date) => { const q = lessonQuery(v, now); return q ? `/lessons?${q}` : '/lessons'; };

/** Drop picked levels that belong to none of the ticked sports (left over from a sport since unticked). */
export function pruneLevels(v: LessonView, lessons: Lesson[]): LessonView {
  if (!lessons.length || !v.levels.length) return v;
  const offered = new Set(lessons.filter((l) => v.sports.includes(l.sport)).map((l) => levelSlug(l.name))); // one slug per class, not per class × level
  return { ...v, levels: v.levels.filter((s) => offered.has(s)) };
}

/**
 * `levelSports`: the sports that have a picked level. A sport with none shows all its classes, so ticking
 * Tennis next to "Swim Skills 1" shows every tennis class. Picked age groups narrow every sport.
 */
export function matchLesson(l: Lesson, v: LessonView, levelSports: Set<string> = new Set()): boolean {
  if (!v.sports.includes(l.sport)) return false;
  if ((v.ages.length || levelSports.has(l.sport)) && !v.ages.includes(l.age) && !v.levels.includes(levelSlug(l.name))) return false;
  if (v.venues.length && !v.venues.includes(venueKey(l))) return false;
  if (!v.days.includes(l.day)) return false;
  const [h, m] = l.start.split(':').map(Number);
  if (v.from !== null && h * 60 + m < v.from * 60) return false;
  if (v.to !== null && h * 60 + m >= v.to * 60) return false;
  if (v.spaces && l.spaces !== null && l.spaces <= 0) return false;
  return true;
}

/** The classes this view shows, in the order given (Monday first, then time). */
export function selectLessons(lessons: Lesson[], v: LessonView): Lesson[] {
  const levelSports = new Set(lessons.filter((l) => v.levels.includes(levelSlug(l.name))).map((l) => l.sport));
  return lessons.filter((l) => matchLesson(l, v, levelSports));
}

// Edinburgh Leisure's coaching terms, from their coaching page. Updated by hand each term: add the next one when they publish it.
export const TERMS: [start: string, end: string][] = [
  ['2026-08-10', '2026-10-11'],
  ['2026-10-19', '2026-12-20'],
  ['2027-01-04', '2027-04-04'],
  ['2027-04-12', '2027-06-27'],
];

const termRange = ([s, e]: [string, string]) =>
  `${formatDay(s)}${s.slice(0, 4) !== e.slice(0, 4) ? ` ${s.slice(0, 4)}` : ''} – ${formatDay(e)} ${e.slice(0, 4)}`;

/**
 * For a calendar: a class's next date on or after `today` that falls in a known term, and that term's last day
 * (the weekly repeat stops there). null when no term is known, so no open-ended repeat is ever offered.
 */
export function nextRun(day: number, today: string, endedToday = false): { date: string; until: string } | null {
  const first = endedToday ? addDays(today, 1) : today; // today's class is over: the series starts next week
  for (const [start, end] of TERMS) {
    if (end < first) continue;
    const from = start > first ? start : first;
    const date = addDays(from, (day - new Date(from + 'T00:00:00Z').getUTCDay() + 7) % 7);
    if (date <= end) return { date, until: end };
  }
  return null;
}

/** "This term: … Next term: …" for a London date (YYYY-MM-DD); either part left out when unknown. */
export function termLine(today: string): string {
  const current = TERMS.find(([s, e]) => s <= today && today <= e);
  const next = TERMS.find(([s]) => s > today);
  return [current && `This term: ${termRange(current)}.`, next && `Next term: ${termRange(next)}.`].filter(Boolean).join(' ');
}

/** Edinburgh's date and minutes past midnight, worked out once per page rather than once per row. */
export interface LondonClock { today: string; mins: number }
export const londonClock = (now: Date): LondonClock => ({ today: londonDate(now), mins: londonMinutes(now.toISOString()) });

/** A class's calendar series as of `clock`: from its next session not yet over, to the end of that term. */
export const lessonRun = (l: Pick<Lesson, 'day' | 'end'>, clock: LondonClock) =>
  nextRun(l.day, clock.today, clock.mins >= +l.end.slice(0, 2) * 60 + +l.end.slice(3));
