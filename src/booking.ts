// Live spaces from Edinburgh Leisure's booking site (GladstoneGo). Their timetable feed is served from a cache of unknown
// age: it said 30 spaces while the booking site had 1 (Dec 2026). One request covers every session of a load, at any
// number of venues, by activity id (it refuses more than 5 siteIds, and needs ids). No login: the anonymous cookie its own page gets.
import { LOADING_MS } from './cache';
import type { Deps } from './data';
import { londonDate } from './time';
import type { RawSlot } from './types';
import { ask, askJson, failed, TIMEOUT_MS } from './upstream';

const BASE = 'https://edinburghleisure.gladstonego.cloud';
const ANON = '/api/samlauthentication/anonymous', SESSIONS = '/api/availability/V2/sessions';
const HEADERS = { 'x-use-sso': '1', accept: 'application/json' }; // what their own page sends
const TIMEOUT = 6000; // usually 1–2 s, up to 4 s for a busy day
// shortcut: ids past this keep the feed's count, so the address stays short; ~100 on a day, ~210 for golf. Split into two requests if it's ever hit
const MAX_IDS = 400;

/** What a load of `buildDay` or `buildVenue` spends here, and what a page load spends once (elCost, data.ts). */
export const SPACES_COST = 1, COOKIE_COST = 1;

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const key = (id: unknown, start: string) => `${id} ${Date.parse(start)}`;

async function anonymous(deps: Deps, timeoutMs: number): Promise<string | null> {
  const res = await ask(deps, BASE + ANON, { init: { headers: HEADERS }, timeoutMs });
  if (!res) return null;
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') || failed('no cookie', BASE + ANON);
}

/**
 * The feed's slots on these dates with `availability` replaced by the booking site's number. A slot it doesn't list,
 * or every slot when it doesn't answer, keeps the feed's. `began`: when this load started (ms), as it must end within
 * LOADING_MS or another visitor starts a second one.
 */
export async function liveSpaces(slots: unknown[], from: string, to: string, deps: Deps, began: number): Promise<(slot: unknown) => unknown> {
  const ids = [...new Set(slots.map(obj)
    .filter((s) => s.data_source === 'gladstone' && String(s.capacity) !== '-1' && /^[A-Za-z0-9]+$/.test(String(s.activity_id ?? '')))
    .map((s) => String(s.activity_id)))];
  if (!ids.length) return (s) => s;
  if (ids.length > MAX_IDS) console.warn(`elfe: ${ids.length} activities on ${from}; asking spaces for ${MAX_IDS}`);
  const within = (ms: number) => Math.max(0, Math.min(ms, began + LOADING_MS - 1000 - deps.now().getTime()));
  const shared = deps.booking ?? {};
  const cookie = await (shared.cookie ??= anonymous(deps, within(TIMEOUT_MS)));
  if (!cookie) return (s) => s;
  const today = londonDate(deps.now()); // they answer 400 to a past date
  const raw = await askJson(deps, `${BASE}${SESSIONS}?webBookableOnly=true&activityIds=${ids.slice(0, MAX_IDS).join(',')}`
    + `&dateFrom=${from > today ? from : today}T00:00:00.000Z&dateTo=${to}T23:59:59.999Z`,
    { init: { headers: { ...HEADERS, cookie } }, timeoutMs: within(TIMEOUT), as: BASE + SESSIONS });
  if (raw !== null && !Array.isArray(raw)) failed('not a list', BASE + SESSIONS);
  const left = new Map<string, number>();
  for (const a of list(raw).map(obj)) for (const l of list(a.locations).map(obj)) for (const s of list(l.slots).map(obj)) {
    const n = obj(s.availability).inCentre;
    if (typeof n === 'number' && Number.isFinite(n)) left.set(key(a.id, String(s.startTime)), n);
  }
  return (slot) => {
    const s = obj(slot) as RawSlot;
    const n = s.data_source === 'gladstone' && String(s.capacity) !== '-1' ? left.get(key(s.activity_id, `${String(s.start_time).replace(' ', 'T')}Z`)) : undefined;
    return n === undefined ? slot : { ...s, availability: n };
  };
}
