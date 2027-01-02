// Museums and galleries. The daily cron (sites.ts) reads their sites, like the theatres', into one `daily`
// row each; this turns a row into sessions, and into the exhibitions open on a date. Facts only, as in stage.ts.
// National Museums Scotland's East Fortune and East Kilbride museums are too far out.
import type { Provider } from './provider';
import { siteJob } from './sites';
import { stageSlots, type Show } from './stage';

/** Something open for weeks that people walk in to: shown as a line above a day's sessions, never as a session. */
export interface Exhibition { title: string; venue: string; from: string; until: string; details: string; book?: string; price?: string } // dates YYYY-MM-DD, London
export interface Museums { events: Show[]; exhibitions: Exhibition[] }

const museum = (name: string, row: string, venues: string[]): Provider<Museums> => ({
  name, venues, activities: ['event', 'exhibition'], kids: true, method: 'daily', cost: 0, daily: siteJob(row),
  sessions: async (dates, _deps, stored) => ({ slots: stageSlots(stored?.events ?? [], dates, name, 'event'), exhibitions: stored?.exhibitions ?? [], stale: false }),
});

export const MUSEUMS: Provider<Museums>[] = [
  museum('National Museums Scotland', 'nms', ['national-museum-of-scotland', 'national-war-museum', 'national-museums-collection-centre']),
  museum('National Library of Scotland', 'nls', ['national-library-of-scotland']),
  museum('City of Edinburgh museums', 'council', ['city-art-centre', 'museum-of-edinburgh', 'lauriston-castle']), // its others list nothing dated: add one here and in sites.ts's COUNCIL when it does
  museum('Dynamic Earth', 'dynamicEarth', ['dynamic-earth']),
  museum('Dovecot Studios', 'dovecot', ['dovecot-studios']),
  museum('Fruitmarket', 'fruitmarket', ['fruitmarket']),
  museum('Royal Scottish Academy', 'rsa', ['royal-scottish-academy']), // exhibitions only
];
