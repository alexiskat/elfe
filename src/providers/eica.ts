// Climbing sessions at EICA Ratho. Edinburgh Leisure runs them but leaves them out of its timetable: they're sold on
// Roller, like AquaDash (aquadash.ts), and one weekly social night is only on a web page. Read by the daily cron, as
// one more live source wouldn't fit the page budget; so spaces are up to a day old and never shown.
import type { Deps } from '../data';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { addDays, londonDate } from '../time';
import type { Slot } from '../types';
import { askJson } from '../upstream';
import { venueBySlug } from '../venues';
import { HOURS, hoursOn } from './hours';
import type { Provider } from './provider';

const VENUE = 'edinburgh-international-climbing-arena';
const CHECKOUT = 'instructorledsessions';
const API = `https://api.roller.app/api/checkout/${CHECKOUT}/product-availability`;
const HEADERS = { accept: 'application/json', 'x-api-key': 'eicaratho', 'x-checkout-slug': CHECKOUT };
export const EICA_BOOK = `https://ecom.roller.app/eicaratho/${CHECKOUT}/en/product`;
const SITE = 'https://www.edinburghleisure.co.uk';
const DAYS = 9; // the week shown, plus the day or two before a failed run is called out of date

// Their product ids. Left out: tasters, group, family, refresher and personal sessions. All are private bookings of the
// same instructor's hours, so each hour would be listed up to seven times.
const PRODUCTS: Record<string, { title: string; tag: string; kids?: true; details: string }> = {
  911422: { title: 'Climbing Start Up', tag: 'Adults only', details: `${SITE}/activities/climbing-start-up-session/` },
  988286: { title: 'Bouldering Start Up', tag: 'Adults only', details: `${SITE}/activities/bouldering-start-up-session/` },
  914111: { title: 'Cragsters', tag: 'Ages 8–12', kids: true, details: `${SITE}/coaching-activities/climbing/` },
  1363295: { title: 'Climbing Rock Tots', tag: 'Adult and child', kids: true, details: `${SITE}/coaching-activities/climbing/` },
};

/** Hand-kept: "every Monday at 7pm", no end time given, booked at reception. */
export const SOCIAL = { title: 'Bouldering Social Night', day: 1, start: '19:00', url: `${SITE}/activities/climbing/`, checked: '2026-12-31' };

export interface EicaSession { product: string; date: string; start: string; end: string }

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(obj);

/** Their day → the sessions we list, or null when none of our products is in it (they list them even on days without one). Untrusted: a malformed session is skipped. */
export function parseEica(raw: unknown): EicaSession[] | null {
  const ours = list(raw).filter((p) => Object.hasOwn(PRODUCTS, String(p.id)));
  if (!ours.length) return null;
  return ours.flatMap((p) => list(p.sessions).flatMap((s) => {
    const date = String(s.date), start = String(s.startTime), end = String(s.endTime);
    return realLocal(`${date} ${start}`) && realLocal(`${date} ${end}`) && end > start ? [{ product: String(p.id), date, start, end }] : [];
  }));
}

/** One date's sessions and the social night; none when the walls are shut, as Roller still offers courses on 1 January. */
export function eicaSlots(sessions: EicaSession[], date: string): Slot[] {
  if (!hoursOn(HOURS.find((h) => h.slug === VENUE)!, date).length) return [];
  const v = venueBySlug(VENUE)!;
  const base = { group: 'Climbing', venueId: v.postId, venueName: v.name, room: '', spaces: null, capacity: null, ask: true as const, cal: true as const };
  const out: Slot[] = sessions.filter((s) => s.date === date && Object.hasOwn(PRODUCTS, s.product)).map((s) => {
    const p = PRODUCTS[s.product];
    return {
      ...base, id: `eica-${s.product}-${`${date}${s.start}`.replace(/\D/g, '')}`, title: p.title, tag: p.tag,
      start: londonLocalToUtcIso(`${date} ${s.start}:00`), end: londonLocalToUtcIso(`${date} ${s.end}:00`),
      cats: p.kids ? ['climbing', 'kids-family'] : ['climbing'], book: `${EICA_BOOK}/${s.product}?date=${date}`, details: p.details,
    };
  });
  if (new Date(date + 'T00:00:00Z').getUTCDay() === SOCIAL.day) {
    out.push({ ...base, id: `eica-social-${date.replace(/\D/g, '')}`, title: SOCIAL.title, start: londonLocalToUtcIso(`${date} ${SOCIAL.start}:00`), end: '', cats: ['climbing'], details: SOCIAL.url });
  }
  return out;
}

/** Their next days, one request each. null on any failure. */
async function fetchEica(deps: Deps): Promise<EicaSession[] | null> {
  const today = londonDate(deps.now());
  const out: EicaSession[] = [];
  for (let i = 0; i < DAYS; i++) {
    const day = parseEica(await askJson(deps, `${API}?date=${addDays(today, i)}`, { init: { headers: HEADERS } }));
    if (!day) return null;
    out.push(...day);
  }
  return out;
}

export const EICA: Provider<EicaSession[]> = {
  name: 'EICA Ratho climbing', venues: [VENUE], activities: ['climb'], method: 'daily', cost: 0,
  daily: { row: 'eica', cron: '0 5 * * *', cost: DAYS + 1, refresh: fetchEica }, // a request a day, the write
  sessions: async (dates, _deps, sessions) => ({ slots: dates.flatMap((d) => eicaSlots(sessions ?? [], d)), stale: false }),
};
