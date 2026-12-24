// Oriam, Scotland's sports performance centre at Heriot-Watt University (Riccarton). Its booking site (GladstoneGo)
// answers public JSON once a visitor has the anonymous cookie its own page gets: one GET for the cookie, one for the
// activity list, one for a week of sessions. No login. Classes only (fitness, walking football, pickleball, tennis
// and squash coaching): court and pitch hire is ~900 slots a day, a different thing from a session.
// Their comments on a class can carry staff contact details: never read, stored or shown.
import type { Deps } from '../data';
import { TIMEOUT_MS, UA } from '../upstream';
import { addDays, londonDate } from '../time';
import type { Slot } from '../types';
import { venueBySlug } from '../venues';
import { liveSlots } from './live';
import type { Provider } from './provider';

const BASE = 'https://oriam.gladstonego.cloud';
export const ORIAM_BOOK = `${BASE}/book`;
export const PROVIDER = 'Oriam';
const KEY = 'https://elfe.cc/_oriam';
const HEADERS = { 'x-use-sso': '1', accept: 'application/json' }; // what their own page sends
// shortcut: hire and staff-only activities picked out by name, so their week stays ~50 KB; a renamed one only makes it bigger
const NOT_CLASS = /Pay & Play|1:1|Box League|Party|Active Rez|COACHES ONLY/i;
const MAX_IDS = 150; // one URL; 51 in Dec 2026

/** Each failure is logged with its cause, as in data.ts (the query is left out: it's a long list of ids). */
const fail = (why: string, path: string) => { console.warn(`elfe: upstream failed: ${why}: ${BASE}${path.split('?')[0]}`); return null; };

async function get(deps: Deps, path: string, cookie?: string): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await deps.fetch(BASE + path, { headers: { ...UA, ...HEADERS, ...(cookie ? { cookie } : {}) }, signal: ctrl.signal });
    return res.ok ? res : fail(`HTTP ${res.status}`, path);
  } catch (e) {
    return fail(ctrl.signal.aborted ? `timed out after ${TIMEOUT_MS} ms` : `network error (${e instanceof Error ? e.message : String(e)})`, path);
  } finally {
    clearTimeout(timer);
  }
}

const json = async (res: Response | null, path: string): Promise<unknown> => {
  try { return res ? JSON.parse(await res.text()) : null; } catch { return fail('not JSON', path); }
};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** A real UTC time as Slot ISO, :59 seconds rounded up (their 10:00 class "ends" 10:59:59), or null. */
const iso = (v: unknown) => {
  const s = str(v), t = UTC.test(s) ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : new Date(Math.ceil(t / 60_000) * 60_000).toISOString();
};

/** The ids of their web-bookable activities that are classes, from their activity list. */
export function classIds(raw: unknown): string[] {
  const ids = (Array.isArray(raw) ? raw : []).map(obj)
    .filter((a) => str(a.id) && !NOT_CLASS.test(`${str(a.name)} ${str(a.description)}`))
    .map((a) => str(a.id));
  // shortcut: past MAX_IDS the rest are left out (so the request URL stays short); split into two requests if it's ever hit
  if (ids.length > MAX_IDS) console.warn(`elfe: Oriam lists ${ids.length} classes; asking for ${MAX_IDS}`);
  return ids.slice(0, MAX_IDS);
}

/** Their sessions → elfe's. Untrusted: a malformed row is skipped. */
export function normaliseOriam(raw: unknown): Slot[] {
  const v = venueBySlug('oriam')!;
  const out: Slot[] = [];
  for (const a of (Array.isArray(raw) ? raw : []).map(obj)) {
    const id = str(a.id).replace(/[^\w-]/g, ''), title = str(a.name); // id: into a calendar path, [\w-] only
    if (a.typeInd !== 'class' || !id || !title) continue;
    const cap = num(obj(a.capacity).maxInCentreBookees);
    for (const [room, l] of (Array.isArray(a.locations) ? a.locations : []).map(obj).entries()) {
      for (const s of (Array.isArray(l.slots) ? l.slots : []).map(obj)) {
        const start = iso(s.startTime), end = iso(s.endTime), left = num(obj(s.availability).inCentre);
        if (!start || !end || end <= start) continue;
        const spaces = left === null ? null : Math.max(0, left);
        out.push({
          // id: the calendar route takes [\w-] only; a second room at the same time gets its own
          id: `oriam-${id}-${start.replace(/\D/g, '').slice(0, 12)}${room ? `-${room}` : ''}`, title, group: str(a.activityGroupDescription), venueId: v.postId, venueName: v.name,
          room: str(l.locationNameToDisplay), start, end,
          spaces, capacity: cap, ...(spaces === null ? { ask: true as const } : {}),
          cats: ['fitness-classes'],
          book: spaces === 0 ? undefined : ORIAM_BOOK, details: v.url, provider: PROVIDER, // full: no Book, as for Edinburgh Leisure's
        });
      }
    }
  }
  return out;
}

/** Oriam's classes, today and the next 7 days, cached by liveSlots. At most 5 subrequests. */
export function oriamSlots(deps: Deps): Promise<{ slots: Slot[]; stale: boolean }> {
  return liveSlots(deps, KEY, async () => {
    const anon = await get(deps, '/api/samlauthentication/anonymous');
    if (!anon) return null;
    const cookie = anon.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    if (!cookie) return fail('no cookie', '/api/samlauthentication/anonymous');
    const LIST = '/api/search/activities/', WEEK = '/api/availability/V2/sessions';
    const list = await json(await get(deps, `${LIST}?siteIds=ORIAM&webBookableOnly=true`, cookie), LIST);
    if (!Array.isArray(list)) return list === null ? null : fail('not a list', LIST);
    const ids = classIds(list);
    if (!ids.length) return []; // no classes on (a holiday break): an answer, not an outage
    const today = londonDate(deps.now());
    const raw = await json(await get(deps, `${WEEK}?webBookableOnly=true&siteIds=ORIAM&activityIds=${ids.map(encodeURIComponent).join(',')}`
      // from 00:00 UTC on London's today, so earlier classes still show, like Edinburgh Leisure's. Not earlier: they answer
      // 400 "DateFrom cannot be in the past" to yesterday, so in summer London's 00:00–01:00 is left out (no classes then)
      + `&dateFrom=${today}T00:00:00.000Z&dateTo=${addDays(today, 7)}T23:59:59.999Z`, cookie), WEEK);
    return Array.isArray(raw) ? normaliseOriam(raw) : raw === null ? null : fail('not a list', WEEK);
  });
}

export const ORIAM: Provider = {
  name: PROVIDER, venues: ['oriam'], activities: ['fitness'], method: 'live',
  cost: 6, // cache read, cookie, activity list, the week, 2 cache writes (live.ts)
  sessions: async (dates, deps) => {
    const { slots, stale } = await oriamSlots(deps);
    return { slots: slots.filter((s) => dates.includes(londonDate(new Date(s.start)))), stale };
  },
};
