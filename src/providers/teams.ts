// Team sports run by clubs and organisers that publish a weekly slot on a web page but no timetable data: hand-kept
// here, like the climbing walls' hours (hours.ts). Each has the date it was last checked against its page; update
// both together. Spaces aren't published: every session is "Check with venue", and Book goes to their page.
// Never add a person's name, email or phone: link the page, which has the contact details.
import type { Slot } from '../types';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { venueBySlug } from '../venues';
import type { Provider } from './provider';

export interface TeamSession {
  slug: string;     // their own id, stable: the calendar route takes [\w-]
  title: string;
  provider: string;
  venue: string;    // venue slug
  room?: string;
  day: number;      // 0 = Sunday … 6 = Saturday
  start: string;    // "HH:MM", London
  end: string;
  months?: [from: number, to: number]; // a season, 1 = January: "circa March to October"
  from?: string;    // first date it runs, YYYY-MM-DD (back after a break)
  tag?: string;     // who it's for, when the title doesn't say
  url: string;      // their page: how to join, price, contact
  checked: string;  // YYYY-MM-DD the page last said this
}

export const TEAMS: TeamSession[] = [
  {
    slug: 'hearts-walking-football-tue', title: 'Walking Football', provider: 'Heart of Midlothian FC', venue: 'world-of-football-corn-exchange',
    day: 2, start: '13:00', end: '14:00', tag: 'Over 50s', url: 'https://www.heartsfc.co.uk/pages/walking-football', checked: '2026-12-20',
  },
  {
    slug: 'hearts-walking-football-thu', title: 'Walking Football', provider: 'Heart of Midlothian FC', venue: 'tynecastle-park', room: 'Community pitch',
    day: 4, start: '18:00', end: '19:00', months: [3, 10], url: 'https://www.heartsfc.co.uk/pages/walking-football', checked: '2026-12-20',
  },
  {
    slug: 'galaxy-touch-wed', title: 'Touch Rugby', provider: 'Galaxy Scotland', venue: 'goldenacre', room: 'Astro',
    day: 3, start: '18:30', end: '20:00', url: 'https://touch.scot/edinburgh/', checked: '2026-12-20',
  },
  {
    slug: 'footy-addicts-corn-exchange-wed', title: '7-a-side Football', provider: 'Footy Addicts', venue: 'world-of-football-corn-exchange',
    day: 3, start: '18:30', end: '19:30', from: '2027-01-06', url: 'https://footyaddicts.com/football-venues/1577-world-of-football-edinburgh', checked: '2026-12-20',
  },
];

const inSeason = (t: TeamSession, date: string) => {
  if (t.from && date < t.from) return false;
  if (!t.months) return true;
  const m = +date.slice(5, 7);
  return t.months[0] <= t.months[1] ? t.months[0] <= m && m <= t.months[1] : m >= t.months[0] || m <= t.months[1];
};

/** The team sessions on one date (YYYY-MM-DD). */
export function teamSlots(date: string, list: TeamSession[] = TEAMS): Slot[] {
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  return list
    .filter((t) => t.day === day && inSeason(t, date) && realLocal(`${date} ${t.start}`) && realLocal(`${date} ${t.end}`))
    .map((t) => {
      const v = venueBySlug(t.venue)!;
      return {
        id: t.slug, title: t.title, group: 'Team sports', venueId: v.postId, venueName: v.name, room: t.room ?? '',
        start: londonLocalToUtcIso(`${date} ${t.start}:00`), end: londonLocalToUtcIso(`${date} ${t.end}:00`),
        spaces: null, capacity: null, cats: ['team-sports'], ...(t.tag ? { tag: t.tag } : {}),
        book: t.url, details: t.url, provider: t.provider, ask: true as const,
      };
    });
}

/** Several clubs, one hand-kept list: the Data sources page lists them under "Team sports". */
export const TEAM_SPORTS: Provider = {
  name: 'Team sports', venues: [...new Set(TEAMS.map((t) => t.venue))], activities: ['team'], method: 'hand-kept', cost: 0,
  sessions: async (dates) => ({ slots: dates.flatMap((d) => teamSlots(d)), stale: false }),
};
