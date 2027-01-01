// ASN Soft Play at Clambers, in the Royal Commonwealth Pool: one weekly session, only on a web page, so hand-kept
// like teams.ts. Update the time and `checked` together. Ordinary soft play has opening hours, not sessions: hours.ts.
import { londonLocalToUtcIso } from '../normalise';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import type { Provider } from './provider';

export const ASN_SOFT_PLAY = { day: 2, start: '16:00', end: '17:00', checked: '2027-01-01' };
const VENUE = 'royal-commonwealth-pool';

export function softPlaySlots(date: string): Slot[] {
  if (new Date(date + 'T00:00:00Z').getUTCDay() !== ASN_SOFT_PLAY.day) return [];
  const v = venueBySlug(VENUE)!;
  return [{
    id: `asn-soft-play-${date.replace(/\D/g, '')}`, title: 'ASN Soft Play', tag: 'Additional support needs, ages 0–10', group: 'Soft play',
    venueId: v.postId, venueName: v.name, room: 'Clambers',
    start: londonLocalToUtcIso(`${date} ${ASN_SOFT_PLAY.start}:00`), end: londonLocalToUtcIso(`${date} ${ASN_SOFT_PLAY.end}:00`),
    spaces: null, capacity: null, ask: true as const, cal: true as const, cats: ['kids-family'],
    details: 'https://www.edinburghleisure.co.uk/activities/asn-soft-play/', // no Book: a pass is bought at reception
  }];
}

export const SOFT_PLAY: Provider = {
  name: 'ASN Soft Play', venues: [VENUE, 'tumbles-at-portobello'], // Tumbles: hours only, but every venue needs a provider
  activities: [], method: 'hand-kept', cost: 0,
  sessions: async (dates) => ({ slots: dates.flatMap(softPlaySlots), stale: false }),
};
