// Live spaces from Edinburgh Leisure's booking site (GladstoneGo). Their timetable feed is served from a cache of unknown
// age: it said 30 spaces while the booking site had 1 (Dec 2026). One request covers every session of a load, at any
// number of venues, by activity id (it refuses more than 5 siteIds, and needs ids). No login: the anonymous cookie its own page gets.
import { LOADING_MS } from './cache';
import type { Deps } from './data';
import { londonDate } from './time';
import { bookUrl } from './normalise';
import type { Slot } from './types';
import { ask, askJson, failed, TIMEOUT_MS } from './upstream';

/** Answers 403 outside the UK (seen from the US, Dec 2026), so to elfe too when Cloudflare runs it there for a visitor abroad. */
export const BOOKING_HOST = 'edinburghleisure.gladstonego.cloud';
const BASE = `https://${BOOKING_HOST}`;
const ANON = '/api/samlauthentication/anonymous', SESSIONS = '/api/availability/V2/sessions';
const HEADERS = { 'x-use-sso': '1', accept: 'application/json' }; // what their own page sends
const TIMEOUT = 12_000; // usually 1–4 s, but the first request for a full weekday (~260 sessions) often takes over 6
// shortcut: sessions past this say "Check with venue", so the address stays short; ~100 on a day, ~210 for golf. Split into two requests if it's ever hit
const MAX_IDS = 400;
const RECENT_MS = 15 * 60_000; // how old a count may be when it stands in for one we couldn't get: as old as any count on the site

// May pass by itself, so it's only news when the load before failed too. Anything else (HTTP 400, not JSON) means they changed something.
const PASSING = /^(timed out|network error|HTTP (408|429|5))/;
const MIN_LISTED = 5; // with fewer sessions than this, the booking site listing none of them can be true

/** What a load of `buildDay` or `buildVenue` spends here, and what a page load spends once (elCost, data.ts). */
export const SPACES_COST = 1, COOKIE_COST = 1;

const NONE = 'no spaces in the answer';
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const key = (id: unknown, start: string) => `${id} ${Date.parse(start)}`;

async function anonymous(deps: Deps, timeoutMs: number, onFail: (why: string) => void): Promise<string | null> {
  const res = await ask(deps, BASE + ANON, { init: { headers: HEADERS }, timeoutMs, onFail });
  if (!res) return null;
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (cookie) return cookie;
  onFail('no cookie');
  return failed('no cookie', BASE + ANON);
}

/** The counts for these activities, or why the booking site didn't give any ('' when it wasn't asked, after a 403). */
async function askSpaces(ids: string[], from: string, to: string, deps: Deps, began: number): Promise<Map<string, number> | string> {
  if (ids.length > MAX_IDS) console.warn(`elfe: ${ids.length} activities on ${from}; asking spaces for ${MAX_IDS}`);
  // a load must end within LOADING_MS, or another visitor starts a second one
  const within = (ms: number) => Math.max(0, Math.min(ms, began + LOADING_MS - 1000 - deps.now().getTime()));
  const shared = deps.booking ?? {};
  const cookie = await (shared.cookie ??= anonymous(deps, within(TIMEOUT_MS), (w) => { shared.noCookie = w; }));
  if (!cookie) return shared.noCookie ?? '';
  let why = '';
  const today = londonDate(deps.now()); // they answer 400 to a past date
  const raw = await askJson(deps, `${BASE}${SESSIONS}?webBookableOnly=true&activityIds=${ids.slice(0, MAX_IDS).join(',')}`
    + `&dateFrom=${from > today ? from : today}T00:00:00.000Z&dateTo=${to}T23:59:59.999Z`,
    { init: { headers: { ...HEADERS, cookie } }, timeoutMs: within(TIMEOUT), as: BASE + SESSIONS, onFail: (w) => { why = w; } });
  if (raw === null) return why;
  const left = new Map<string, number>();
  for (const a of list(raw).map(obj)) for (const l of list(a.locations).map(obj)) for (const s of list(l.slots).map(obj)) {
    const n = obj(s.availability).inCentre;
    if (typeof n === 'number' && Number.isFinite(n)) left.set(key(a.id, String(s.startTime)), Math.max(0, n));
  }
  if (!left.size) failed(NONE, BASE + SESSIONS);
  return left.size ? left : NONE;
}

/** What a day or week keeps about its spaces: when the booking site last gave them, and whether it failed since. */
export interface SpacesAge { spacesAt?: string; spacesFailed?: 'blocked' | 'failed' }

/**
 * Real spaces for these dates' sessions: `set` puts them on a session. When the booking site doesn't answer, the ones in
 * `last` (the copy before) if it gave them in the last 15 minutes, else "Check with venue", as for a session it doesn't
 * list. Never the feed's count. `began`: when this load started (ms).
 */
export async function liveSpaces(slots: Slot[], from: string, to: string, deps: Deps, began: number, last: (SpacesAge & { slots: Slot[] }) | null): Promise<{ set: (s: Slot) => Slot; age: SpacesAge }> {
  const ids = [...new Set(slots.flatMap((s) => s.act ?? []))];
  if (!ids.length) return { set: (s) => s, age: {} };
  const got = await askSpaces(ids, from, to, deps, began);
  let left = typeof got === 'string' ? null : got;
  const why = typeof got === 'string' ? got : NONE;
  const asked = slots.filter((s) => s.act);
  // a 403 has its own alert (alertBlocked)
  if (!deps.blocked?.has(BOOKING_HOST) && deps.booking && why
    && (why === NONE ? asked.length >= MIN_LISTED && !asked.some((s) => left?.has(key(s.act, s.start)))
      : !PASSING.test(why) || last?.spacesFailed === 'failed')) deps.booking.fault = PASSING.test(why) ? `${why}, twice running` : why;
  const now = deps.now();
  const age: SpacesAge = left ? { spacesAt: now.toISOString() } : { ...(last?.spacesAt ? { spacesAt: last.spacesAt } : {}), spacesFailed: deps.blocked?.has(BOOKING_HOST) ? 'blocked' : 'failed' };
  if (!left && last?.spacesAt && now.getTime() - Date.parse(last.spacesAt) < RECENT_MS)
    left = new Map(last.slots.flatMap((s) => (s.act && s.spaces !== null ? [[key(s.act, s.start), s.spaces] as const] : [])));
  const set = (s: Slot): Slot => {
    if (!s.act) return s;
    // not listed: none were in 440 sessions a week ahead, full ones included (Dec 2026), so it's rare, and the feed's count can't be trusted
    const { ask: _ask, cal: _cal, ...rest } = s;
    const n = left?.get(key(s.act, s.start));
    const book = n === 0 ? undefined : bookUrl(s.act, s.start);
    return n === undefined ? { ...rest, book, spaces: null, ask: true, cal: true } : { ...rest, book, spaces: n };
  };
  return { set, age };
}
