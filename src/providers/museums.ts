// National Museums Scotland's Edinburgh museums. Its site has a page per event and exhibition, so the daily GitHub job
// (scripts/stage.ts) reads them, like the theatres, into one `daily` row; this turns the row into sessions, and into the
// exhibitions open on a date. Facts only, as in stage.ts. Its museums at East Fortune and East Kilbride are too far out.
import type { Provider } from './provider';
import { stageSlots, type Show } from './stage';

/** Something open for weeks that people walk in to: shown as a line above a day's sessions, never as a session. */
export interface Exhibition { title: string; venue: string; from: string; until: string; details: string; book?: string; price?: string } // dates YYYY-MM-DD, London
export interface Museums { events: Show[]; exhibitions: Exhibition[] }

const NAME = 'National Museums Scotland';

export const MUSEUMS: Provider<Museums> = {
  name: NAME, venues: ['national-museum-of-scotland', 'national-war-museum', 'national-museums-collection-centre'],
  activities: ['event', 'exhibition'], kids: true, method: 'daily', cost: 0, daily: { row: 'nms' },
  sessions: async (dates, _deps, row) => ({ slots: stageSlots(row?.events ?? [], dates, NAME, 'event'), exhibitions: row?.exhibitions ?? [], stale: false }),
};
