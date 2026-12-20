export type Chip = 'swim' | 'fitness' | 'gym' | 'golf' | 'kids';
export type WindowName = 'today' | 'tomorrow' | 'weekend';
export interface Venue { postId: number; code: string; name: string; slug: string; address: string; postcode: string; lat: number; lng: number; url: string; golf?: true }
export interface Slot {
  id: string; title: string; group: string; venueId: number; venueName: string; room: string;
  start: string; end: string;          // ISO UTC, e.g. "2027-07-01T13:00:00.000Z"
  spaces: number | null;               // null = drop in, 0 = full or closed
  capacity: number | null;
  cats: string[];                      // category slugs
  book?: string; details: string; instructor?: string;
  closed?: true;                       // a closure (pool, sauna, holiday): shown so people don't set off for nothing
  tag?: string;                        // "Women only", "Men only" or "Adults only", when the title doesn't say so
  sub?: string;                        // the class under an umbrella title: "Pickleball" under "Social Sports"
}
export interface DayData { date: string; fetchedAt: string; slots: Slot[]; staleVenues: number[] }
export interface RawSlot { [k: string]: unknown }   // the WordPress slot object as received
export interface Env {
  ASSETS: Fetcher;
  DB?: D1Database;          // click counts (migrations/); absent in tests
  CF_BEACON_TOKEN?: string; // Cloudflare Web Analytics site token, set at deploy
}
