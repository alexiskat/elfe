// AquaDash, the inflatable course at the Royal Commonwealth Pool. Edinburgh Leisure runs it but leaves it out of its
// timetable: it's sold on Roller, whose booking page asks for one day at a time as public JSON. No login; the
// "key" is the venue's name in the page's address. So its venue is Edinburgh Leisure's, not one in venues-other.json.
import type { Deps } from '../data';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { TIMEOUT_MS, UA } from '../upstream';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import { liveSlots } from './live';
import type { Provider } from './provider';

const PRODUCT = '921776';
const API = 'https://api.roller.app/api/checkout/activities/product-availability';
export const AQUADASH_BOOK = `https://ecom.roller.app/royalcommonwealthpool/activities/en/product/${PRODUCT}`;
const DETAILS = 'https://www.edinburghleisure.co.uk/activities/aquadash/';
const HEADERS = { ...UA, accept: 'application/json', 'x-api-key': 'royalcommonwealthpool', 'x-checkout-slug': 'activities' };
const KEY = 'https://elfe.cc/_aquadash';
const VENUE = 'royal-commonwealth-pool';

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(obj);

/** Their day → elfe's sessions. Untrusted: a malformed session is skipped. */
export function normaliseAquadash(raw: unknown): Slot[] {
  const v = venueBySlug(VENUE)!;
  const product = list(raw).find((p) => p.id === PRODUCT);
  const cap = Number(obj(list(obj(list(product?.products)[0]).locations)[0]).capacity) || null;
  const out: Slot[] = [];
  for (const s of list(product?.sessions)) {
    const from = `${s.date} ${s.startTime}`, to = `${s.date} ${s.endTime}`;
    if (!realLocal(from) || !realLocal(to) || to <= from) continue;
    const spaces = typeof s.capacityRemaining === 'number' ? Math.max(0, s.capacityRemaining) : null;
    out.push({
      id: `aquadash-${from.replace(/\D/g, '')}`, title: 'AquaDash', group: 'AquaDash', venueId: v.postId, venueName: v.name, room: '',
      start: londonLocalToUtcIso(from), end: londonLocalToUtcIso(to),
      spaces, capacity: cap, ...(spaces === null ? { ask: true as const } : {}),
      cats: ['pool', 'kids-family'], // ages 6 and up
      book: spaces === 0 || s.onlineSalesOpen === false ? undefined : `${AQUADASH_BOOK}?date=${s.date}`, details: DETAILS,
    });
  }
  return out;
}

/** One day from Roller, or null. Each failure is logged with its cause, as in data.ts. */
async function fetchDay(deps: Deps, date: string): Promise<Slot[] | null> {
  const url = `${API}?date=${date}`;
  const fail = (why: string) => { console.warn(`elfe: upstream failed: ${why}: ${url}`); return null; };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await deps.fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) return fail(`HTTP ${res.status}`);
    const text = await res.text();
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return fail('not JSON'); }
    return Array.isArray(raw) ? normaliseAquadash(raw) : fail('not a list');
  } catch (e) {
    return fail(ctrl.signal.aborted ? `timed out after ${TIMEOUT_MS} ms` : `network error (${e instanceof Error ? e.message : String(e)})`);
  } finally {
    clearTimeout(timer);
  }
}

export const AQUADASH: Provider = {
  name: 'AquaDash', venues: [VENUE], activities: ['swim'], method: 'live',
  cost: 0, dayCost: 4, // each day: cache read, the day, 2 cache writes (live.ts)
  sessions: async (dates, deps) => {
    const days = await Promise.all(dates.map((d) => liveSlots(deps, `${KEY}/${d}`, () => fetchDay(deps, d))));
    return { slots: days.flatMap((d) => d.slots), stale: days.some((d) => d.stale) };
  },
};
