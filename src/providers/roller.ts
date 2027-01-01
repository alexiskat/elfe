// Roller, the booking system behind several Edinburgh Leisure extras, read by the daily cron: one venue's booking
// pages, a request a day to each. (AquaDash reads it live instead: aquadash.ts.)
import type { Deps } from '../data';
import { realLocal } from '../normalise';
import { addDays, londonDate } from '../time';
import { askJson, failed } from '../upstream';

const DAYS = 9;    // the week shown, plus the day or two before a failed run is called out of date
const RETRIES = 3; // in one run: a single failed request would lose the whole refresh

/** Where a booking page is for visitors. */
export const rollerShop = (venue: string, page: string) => `https://ecom.roller.app/${venue}/${page}/en`;

/** Worst-case subrequests of reading this many pages and writing the row. */
export const rollerCost = (pages: number) => pages * DAYS + RETRIES + 1;

/** Every page's next days through `parse` (null: an answer we don't know). null when a day still fails after the retries. */
export async function rollerDays<T>(deps: Deps, venue: string, pages: string[], parse: (raw: unknown) => T[] | null): Promise<T[] | null> {
  const today = londonDate(deps.now());
  const out: T[] = [];
  const queue = pages.flatMap((page) => Array.from({ length: DAYS }, (_, i) => ({ page, url: `https://api.roller.app/api/checkout/${page}/product-availability?date=${addDays(today, i)}` })));
  let retries = RETRIES;
  for (const q of queue) { // a failed one joins the end, so it's asked again after the others, not at once
    const headers = { accept: 'application/json', 'x-api-key': venue, 'x-checkout-slug': q.page };
    const raw = await askJson(deps, q.url, { init: { headers }, timeoutMs: 10_000 }); // nobody is waiting for this one
    const day = raw === null ? null : parse(raw) ?? failed('none of our products', q.url);
    if (day) out.push(...day);
    else if (retries-- > 0) queue.push(q);
    else return null;
  }
  return out;
}

export interface RollerSession { product: string; date: string; start: string; end: string }

const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(obj);

/**
 * One day's answer → the sessions of `products`, or null when none of those is in it (they're listed even on days
 * without a session). `hideFull`: products booked whole (a simulator, an instructor), whose booked hours are dropped.
 * Untrusted: a malformed session is skipped.
 */
export function parseRoller(raw: unknown, products: string[], hideFull: string[] = []): RollerSession[] | null {
  const ours = list(raw).filter((p) => products.includes(String(p.id)));
  if (!ours.length) return null;
  return ours.flatMap((p) => list(p.sessions).flatMap((s) => {
    const product = String(p.id), date = String(s.date), start = String(s.startTime), end = String(s.endTime);
    const booked = hideFull.includes(product) && typeof s.capacityRemaining === 'number' && s.capacityRemaining <= 0;
    return !booked && realLocal(`${date} ${start}`) && realLocal(`${date} ${end}`) && end > start ? [{ product, date, start, end }] : [];
  }));
}
