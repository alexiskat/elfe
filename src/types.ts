import type { Exhibition } from './providers/museums';

export type WindowName = 'today' | 'tomorrow' | 'weekend';
// postId: Edinburgh Leisure's WordPress id; other providers' venues get ids from 900001 up (src/venues-other.json).
export interface Venue { postId: number; code: string; name: string; slug: string; address: string; postcode: string; lat: number; lng: number; url: string; golf?: true; provider?: string }
export interface Slot {
  id: string; title: string; group: string; venueId: number; venueName: string; room: string;
  start: string; end: string;          // ISO UTC, e.g. "2027-07-01T13:00:00.000Z"; end '' = not published (some theatre)
  spaces: number | null;               // null = drop in, 0 = full or closed
  capacity: number | null;
  cats: string[];                      // category slugs
  act?: string;                        // the booking site's activity id, when it has the spaces (src/booking.ts)
  book?: string; details: string; instructor?: string;
  closed?: true;                       // a closure (pool, sauna, holiday): shown so people don't set off for nothing
  tag?: string;                        // "Women only", "Men only" or "Adults only", when the title doesn't say so
  sub?: string;                        // the class under an umbrella title: "Pickleball" under "Social Sports"
  provider?: string;                   // who runs it, when not Edinburgh Leisure: "The Climbing Hangar"
  ask?: true;                          // "Check with venue": the provider doesn't publish spaces, or we couldn't get them (spaces is null)
  cal?: true;                          // can go in a calendar even with `ask`: its id doesn't change
  age?: string;                        // age rating or guide of a film or show: "12A", "3+"
  badge?: 'Sold out' | 'Few left';     // shown instead of a count: a theatre says which, never how many
}
// staleProviders: names of providers that failed at a venue that isn't theirs (AquaDash): the venue's own times are fine.
// fetchedAt: when every venue was last asked. goodAt: when an out-of-date venue last answered (its sessions are from then); '' = never, and it's failed more than once.
// spacesAt: when the booking site last gave the spaces; spacesFailed: it didn't the last time it was asked ('blocked': 403) (src/booking.ts).
// exhibitions: open that day (src/providers/museums.ts).
export interface DayData { date: string; fetchedAt: string; slots: Slot[]; exhibitions?: Exhibition[]; staleVenues: number[]; staleProviders?: string[]; goodAt?: Record<number, string>; spacesAt?: string; spacesFailed?: 'blocked' | 'failed' }
export interface RawSlot { [k: string]: unknown }   // the WordPress slot object as received
export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;          // click counts and other providers' daily data (migrations/); absent in tests
  CF_BEACON_TOKEN?: string; // Cloudflare Web Analytics site token, set at deploy
  DAILY?: Fetcher;          // the Worker elfe-daily, near London (src/daily.ts); absent in tests
  SLACK_WEBHOOK_URL?: string; // secret: cron failures and 403s post to #elfe (src/slack.ts)
}

/** What elfe-daily answers: each row's outcome, and the sites that answered 403. */
export interface DailyRun { result: Record<string, 'ok' | 'failed'>; blocked: string[] }
