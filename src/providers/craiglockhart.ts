// Craiglockhart's extras that Edinburgh Leisure sells on Roller, outside its timetable: the golf simulator (Golf, on
// the timetable) and adult pickleball courses (on /lessons). One daily row for both; spaces are up to a day old, so never shown.
import type { Lesson } from '../coaching';
import { londonLocalToUtcIso } from '../normalise';
import { formatDay } from '../time';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import type { Provider } from './provider';
import { parseRoller, rollerCost, rollerDays, rollerShop, type RollerSession } from './roller';
import { upcomingCourses } from './snow';

const VENUE = 'craiglockhart-leisure-tennis-centre';
const ROLLER = 'craiglockhartleisureandtenniscentre';
const SIMULATOR = '1092905';
const SIMULATOR_SHOP = `${rollerShop(ROLLER, 'golfsimulator')}/product/${SIMULATOR}`;
const COURSES_SHOP = `${rollerShop(ROLLER, 'pickleballcoaching')}/product`;
const SITE = 'https://www.edinburghleisure.co.uk/activities';

// Their product ids, by hand: a new course doesn't show until it's added.
const COURSES: Record<string, { name: string; weeks: number }> = {
  1032221: { name: 'New to Pickleball', weeks: 4 },
  1091681: { name: 'Beginner Pickleball', weeks: 6 },
  1091697: { name: 'Beginner Plus Pickleball', weeks: 6 },
  1091699: { name: 'Improver Pickleball', weeks: 6 },
  1091701: { name: 'Improver Plus Pickleball', weeks: 6 },
};

export const parseCraiglockhart = (raw: unknown) => parseRoller(raw, [SIMULATOR, ...Object.keys(COURSES)], [SIMULATOR]);

/** One date's free simulator hours. */
export function simulatorSlots(sessions: RollerSession[], date: string): Slot[] {
  const v = venueBySlug(VENUE)!;
  return sessions.filter((s) => s.product === SIMULATOR && s.date === date).map((s) => ({
    id: `simulator-${`${date}${s.start}`.replace(/\D/g, '')}`, title: 'Golf Simulator', group: 'Golf', venueId: v.postId, venueName: v.name, room: '',
    start: londonLocalToUtcIso(`${date} ${s.start}:00`), end: londonLocalToUtcIso(`${date} ${s.end}:00`),
    spaces: null, capacity: null, ask: true as const, cal: true as const, cats: ['golf'],
    book: `${SIMULATOR_SHOP}?date=${date}`, details: `${SITE}/golf-simulator/`,
  }));
}

/** The pickleball courses, once per weekday and time, each with its next session from `today`. */
export function pickleballLessons(sessions: RollerSession[], today: string): Lesson[] {
  const v = venueBySlug(VENUE)!;
  return upcomingCourses(sessions.filter((s) => Object.hasOwn(COURSES, s.product)).map((s) => {
    const c = COURSES[s.product], day = new Date(s.date + 'T00:00:00Z').getUTCDay();
    return {
      id: -(+s.product * 100_000 + day * 10_000 + +s.start.replace(':', '')), // negative: never the same as a Course Pro class id
      name: c.name, sport: 'pickleball', age: 'adult', asn: false, venue: v.name, venueSlug: v.slug, lat: v.lat, lng: v.lng,
      day, start: s.start, end: s.end, spaces: null,
      provider: 'Edinburgh Leisure', book: `${COURSES_SHOP}/${s.product}`, // no calendar button: these don't follow the school terms
      starts: s.date, note: `${c.weeks}-week course, next session ${formatDay(s.date)}`,
    };
  }), today);
}

export const CRAIGLOCKHART: Provider<RollerSession[]> = {
  name: 'Craiglockhart golf simulator', venues: [VENUE], activities: ['golf'], method: 'daily', cost: 0,
  daily: {
    row: 'craiglockhart', cron: '0 5 * * *', cost: rollerCost(2),
    refresh: (deps) => rollerDays(deps, ROLLER, ['golfsimulator', 'pickleballcoaching'], parseCraiglockhart),
  },
  sessions: async (dates, _deps, sessions) => ({ slots: dates.flatMap((d) => simulatorSlots(sessions ?? [], d)), stale: false }),
};
