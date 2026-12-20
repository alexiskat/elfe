// Eden Rock Edinburgh (Loanhead): weekly classes booked on its Wix site. The schedule is a snapshot,
// src/providers/eden.json, rebuilt weekly by scripts/eden.ts (CI: eden.yml), since their pages are too heavy
// to read in the Worker. Spaces aren't in it: every class is "Check with venue", booked on their calendar page.
import type { Slot } from '../types';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { venueBySlug } from '../venues';
import type { EdenClass } from '../../scripts/eden';
import classes from './eden.json';
import type { Provider } from './provider';

export const PROVIDER = 'Eden Rock';
const SITE = 'https://www.edenrockclimbing.com';

/** The classes on one date (YYYY-MM-DD): its weekday, within the series, and on a listed date when there's a list. */
export function edenSlots(date: string, list: EdenClass[] = classes as EdenClass[]): Slot[] {
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  const v = venueBySlug('eden-rock-edinburgh')!;
  return list
    .filter((c) => c.day === day && c.from <= date && date <= c.until && (!c.dates || c.dates.includes(date)) && realLocal(`${date} ${c.start}`) && realLocal(`${date} ${c.end}`))
    .map((c) => ({
      id: `er-${c.slug}`, title: c.title, group: 'Climbing', venueId: v.postId, venueName: v.name, room: '',
      start: londonLocalToUtcIso(`${date} ${c.start}:00`), end: londonLocalToUtcIso(`${date} ${c.end}:00`),
      spaces: null, capacity: null, cats: c.kids ? ['climbing', 'kids-family'] : ['climbing'],
      book: `${SITE}/booking-calendar/${c.slug}`, details: `${SITE}/service-page/${c.slug}`, provider: PROVIDER, ask: true as const,
    }));
}

export const EDEN: Provider = {
  name: PROVIDER, venues: ['eden-rock-edinburgh'], activities: ['climb'], method: 'snapshot', cost: 0,
  sessions: async (dates) => ({ slots: dates.flatMap((d) => edenSlots(d)), stale: false }),
};
