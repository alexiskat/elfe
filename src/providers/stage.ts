// Theatres and cinemas. Each site needs a page per show, so the daily cron reads each in a call of its own (sites.ts)
// and stores one `daily` row per provider; this turns a row into sessions.
// Facts only (title, times, age rating, length, price, booking link): never their descriptions, images or cast.
import type { What } from '../activities';
import { CHIP_CATS } from '../activities';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import type { Provider } from './provider';
import { siteJob } from './sites';

export interface Showing {
  id: string;     // their booking id
  start: string;  // "YYYY-MM-DD HH:MM", London
  mins?: number;  // start to finish (a cinema's includes the adverts); none = they don't say
  book?: string;  // none: nothing to book online, see the details page
  dropIn?: true;
  price?: string; // "£15", "£15–£40"
  room?: string;
  badge?: 'Sold out' | 'Few left';
}
export interface Show {
  title: string;
  venue: string;  // slug
  details: string;
  kids?: true;
  age?: string;   // "U", "12A", "3+"
  genre?: string;
  length?: number; // minutes, as they publish it
  times: Showing[];
}

/** "45 min", "2h", "1h 24m". */
export const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);

export function stageSlots(shows: Show[], dates: string[], provider: string, what: What): Slot[] {
  return shows.flatMap((s) => {
    const v = venueBySlug(s.venue);
    if (!v) return [];
    return s.times.filter((t) => dates.includes(t.start.slice(0, 10)) && realLocal(t.start)).map((t): Slot => {
      const start = londonLocalToUtcIso(`${t.start}:00`);
      return {
        id: `s${t.id}`, title: s.title, group: '', venueId: v.postId, venueName: v.name, room: t.room ?? '',
        start, end: t.mins ? new Date(Date.parse(start) + t.mins * 60_000).toISOString() : '',
        spaces: t.badge === 'Sold out' ? 0 : null, capacity: null,
        cats: s.kids ? [CHIP_CATS[what], CHIP_CATS.kids] : [CHIP_CATS[what]],
        ...(t.book ? { book: t.book } : {}), details: s.details, provider,
        sub: [t.price ?? s.genre, s.length && duration(s.length)].filter(Boolean).join(' · ') || undefined,
        ...(s.age ? { age: s.age } : {}),
        ...(t.badge ? { badge: t.badge } : t.dropIn ? {} : { ask: true as const }), cal: true,
      };
    });
  });
}

const site = (name: string, row: string, what: What, venues: string[], parts?: number): Provider<Show[]> => ({
  name, venues, activities: [what], method: 'daily', cost: 0, daily: siteJob(row, parts),
  sessions: async (dates, _deps, shows) => ({ slots: stageSlots(shows ?? [], dates, name, what), stale: false }),
});

export const STAGE = [
  site('Capital Theatres', 'capital', 'theatre', ['festival-theatre', 'kings-theatre', 'studio-theatre']),
  site('Traverse Theatre', 'traverse', 'theatre', ['traverse-theatre']),
  site('Filmhouse', 'filmhouse', 'film', ['filmhouse'], 3),
  site('Dominion Cinema', 'dominion', 'film', ['dominion-cinema']),
  site('Royal Lyceum Theatre', 'lyceum', 'theatre', ['royal-lyceum-theatre']),
  site('Church Hill Theatre', 'churchHill', 'theatre', ['church-hill-theatre']),
  site('Bedlam Theatre', 'bedlam', 'theatre', ['bedlam-theatre']),
  site('Scotsman Picturehouse', 'scotsman', 'film', ['scotsman-picturehouse']),
];
