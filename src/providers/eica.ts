// Climbing sessions at EICA Ratho. Edinburgh Leisure runs them but leaves them out of its timetable: they're sold on
// Roller, like AquaDash (aquadash.ts), and two weekly sessions are only on web pages. Read by the daily cron, as
// one more live source wouldn't fit the page budget; so spaces are up to a day old and never shown.
import type { Deps } from '../data';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { addDays, londonDate } from '../time';
import type { Slot } from '../types';
import { askJson, failed } from '../upstream';
import { venueBySlug } from '../venues';
import { HOURS, hoursOn } from './hours';
import type { Provider } from './provider';

const VENUE = 'edinburgh-international-climbing-arena';
const COURSES = 'instructorledsessions', CLIP = 'activities'; // their two booking pages
const api = (page: string, date: string) => `https://api.roller.app/api/checkout/${page}/product-availability?date=${date}`;
const shop = (page: string) => `https://ecom.roller.app/eicaratho/${page}/en`;
export const EICA_BOOK = `${shop(COURSES)}/product`;
const SITE = 'https://www.edinburghleisure.co.uk';
const DAYS = 9;    // the week shown, plus the day or two before a failed run is called out of date
const RETRIES = 3; // in one run: a single failed request would lose the whole refresh

// Their product ids, by hand: a new product doesn't show until it's added. Not here: NICAS Clip courses, which give no dates.
const PRODUCTS: Record<string, { title: string; tag?: string; kids?: true; page?: string; details: string }> = {
  911422: { title: 'Climbing Start Up', tag: 'Adults only', details: `${SITE}/activities/climbing-start-up-session/` },
  988286: { title: 'Bouldering Start Up', tag: 'Adults only', details: `${SITE}/activities/bouldering-start-up-session/` },
  914111: { title: 'Cragsters', tag: 'Ages 8–12', kids: true, details: `${SITE}/activities/cragsters/` },
  1363295: { title: 'Climbing RockTots', tag: 'Ages 3–5', kids: true, details: `${SITE}/activities/climbing-rock-tots/` },
  908041: { title: "Clip 'n Climb", tag: 'Ages 4 and up', kids: true, page: CLIP, details: `${SITE}/activities/clip-n-climb/` },
};
// Private bookings of the same instructor's hours: one Session per start time, naming what can still be booked then,
// or each hour would be listed up to seven times. Once booked, the hour is gone, so it isn't stored.
const INSTRUCTOR: Record<string, string> = {
  908511: 'individual taster', 939533: 'family taster', 908061: 'group taster', 977533: 'bouldering taster',
  908520: 'refresher', 908514: 'personal coaching', 908517: 'personal coaching',
};

/** Hand-kept from their web pages. The social night gives no end time, and is booked at reception. */
export const WEEKLY = [
  { id: 'social', title: 'Bouldering Social Night', day: 1, start: '19:00', end: '', url: `${SITE}/activities/climbing/`, checked: '2026-12-31' },
  { id: 'quiet', title: 'Quiet Climbing', day: 5, start: '10:00', end: '12:00', url: `${SITE}/activities/quiet-climbing/`, checked: '2027-01-01' },
];

export interface EicaSession { product: string; date: string; start: string; end: string }

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(obj);

/** Their day → the sessions we list, or null when none of our products is in it (they list them even on days without one). Untrusted: a malformed session is skipped. */
export function parseEica(raw: unknown): EicaSession[] | null {
  const ours = list(raw).filter((p) => Object.hasOwn(PRODUCTS, String(p.id)) || Object.hasOwn(INSTRUCTOR, String(p.id)));
  if (!ours.length) return null;
  return ours.flatMap((p) => list(p.sessions).flatMap((s) => {
    const product = String(p.id), date = String(s.date), start = String(s.startTime), end = String(s.endTime);
    const booked = Object.hasOwn(INSTRUCTOR, product) && typeof s.capacityRemaining === 'number' && s.capacityRemaining <= 0;
    return !booked && realLocal(`${date} ${start}`) && realLocal(`${date} ${end}`) && end > start ? [{ product, date, start, end }] : [];
  }));
}

/** One date's sessions, the weekly ones included; none when the walls are shut, as Roller still offers courses on 1 January. */
export function eicaSlots(sessions: EicaSession[], date: string): Slot[] {
  if (!hoursOn(HOURS.find((h) => h.slug === VENUE)!, date).length) return [];
  const v = venueBySlug(VENUE)!;
  const digits = (s: string) => s.replace(/\D/g, '');
  const at = (time: string) => londonLocalToUtcIso(`${date} ${time}:00`);
  const cats = (kids?: boolean) => (kids ? ['climbing', 'kids-family'] : ['climbing']);
  const base = { group: 'Climbing', venueId: v.postId, venueName: v.name, room: '', spaces: null, capacity: null, ask: true as const, cal: true as const };
  const today = sessions.filter((s) => s.date === date);
  const out: Slot[] = today.filter((s) => Object.hasOwn(PRODUCTS, s.product)).map((s) => {
    const p = PRODUCTS[s.product];
    return {
      ...base, id: `eica-${s.product}-${digits(date + s.start)}`, title: p.title, ...(p.tag ? { tag: p.tag } : {}),
      start: at(s.start), end: at(s.end), cats: cats(p.kids), book: `${shop(p.page ?? COURSES)}/product/${s.product}?date=${date}`, details: p.details,
    };
  });
  const instructor = today.filter((s) => Object.hasOwn(INSTRUCTOR, s.product));
  for (const start of new Set(instructor.map((s) => s.start))) {
    const free = Object.keys(INSTRUCTOR).filter((id) => instructor.some((s) => s.start === start && s.product === id));
    const names = [...new Set(free.map((id) => INSTRUCTOR[id]))].join(', ');
    out.push({
      ...base, id: `eica-instructor-${digits(date + start)}`, title: 'Climbing with an Instructor', sub: names[0].toUpperCase() + names.slice(1),
      start: at(start), end: '', // 60 or 90 minutes, depending on which is booked
      cats: cats(free.includes('939533')), book: `${shop(COURSES)}/home`, details: `${SITE}/coaching-activities/climbing/`,
    });
  }
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  for (const w of WEEKLY.filter((x) => x.day === day)) {
    out.push({ ...base, id: `eica-${w.id}-${digits(date)}`, title: w.title, start: at(w.start), end: w.end && at(w.end), cats: cats(), details: w.url });
  }
  return out;
}

/** Their next days, a request a day to each booking page. null when one still fails after the retries. */
async function fetchEica(deps: Deps): Promise<EicaSession[] | null> {
  const today = londonDate(deps.now());
  const out: EicaSession[] = [];
  const queue = [COURSES, CLIP].flatMap((page) => Array.from({ length: DAYS }, (_, i) => ({ page, url: api(page, addDays(today, i)) })));
  let retries = RETRIES;
  for (const q of queue) { // a failed one joins the end, so it's asked again after the others, not at once
    const headers = { accept: 'application/json', 'x-api-key': 'eicaratho', 'x-checkout-slug': q.page };
    const raw = await askJson(deps, q.url, { init: { headers }, timeoutMs: 10_000 }); // nobody is waiting for this one
    const day = raw === null ? null : parseEica(raw) ?? failed('none of our products', q.url);
    if (day) out.push(...day);
    else if (retries-- > 0) queue.push(q);
    else return null;
  }
  return out;
}

export const EICA: Provider<EicaSession[]> = {
  name: 'EICA Ratho climbing', venues: [VENUE], activities: ['climb'], method: 'daily', cost: 0,
  daily: { row: 'eica', cron: '45 5 * * *', cost: 2 * DAYS + RETRIES + 1, refresh: fetchEica }, // its own run: ~450 KB of JSON takes much of a run's 10 ms of CPU
  sessions: async (dates, _deps, sessions) => ({ slots: dates.flatMap((d) => eicaSlots(sessions ?? [], d)), stale: false }),
};
