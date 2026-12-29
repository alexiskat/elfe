import type { RawSlot, Slot } from './types';
import { venueById } from './venues';

const BOOK = 'https://edinburghleisure.gladstonego.cloud/book/calendar/';
/** Their booking page for one session; `start` is ISO UTC. */
export const bookUrl = (act: string, start: string) => `${BOOK}${act}?activityDate=${start.replace('.000Z', 'Z')}`;
const DETAILS = 'https://www.edinburghleisure.co.uk/?p=';
// Class post ids whose page 404s upstream; these link to the venue page instead.
// The weekly link check (scripts/links.ts) opens a "links" issue when a new one needs adding.
const DEAD_POSTS = new Set(['23441', '13994', '6237', '6257', '6256', '6287', '6220']); // Flexibility, 9yrs to 15yrs Swim, BODYJAM, ASN Family Swim, L1FT, Powerhoop, Circuits (Dec 2026)

const londonParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** "YYYY-MM-DD HH:MM:SS" in Europe/London → ISO UTC. */
/** A real local time, "YYYY-MM-DD HH:MM[:SS]" (or with T): londonLocalToUtcIso throws on anything else, so check upstream values first. */
export const realLocal = (s: string) =>
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s)
  && new Date(s.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) === s.slice(0, 10); // 31 Feb would roll over to March

export function londonLocalToUtcIso(local: string): string {
  const asUtc = Date.parse(local.replace(' ', 'T') + 'Z');
  const p = Object.fromEntries(londonParts.formatToParts(asUtc).map((x) => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(asUtc - (shown - asUtc)).toISOString();
}

/** Links from their API end up in href: only plain https URLs get through. */
function httpsOnly(u: unknown): string | undefined {
  try { return typeof u === 'string' && new URL(u).protocol === 'https:' ? u : undefined; } catch { return undefined; }
}

const utcIso = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toISOString();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s: unknown): string {
  return String(s ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .trim();
}

/** WordPress slot → Slot, or null when it should not be shown. */
// Every golf tee time is titled "Golf"; activity_name says "18 Hole Thu 08:50".
function golfTitle(cats: string[], activity: unknown): string | null {
  const m = cats.includes('golf') && typeof activity === 'string' ? activity.match(/^(\d+) Hole/i) : null;
  return m ? `${m[1]}-hole tee time` : null;
}

// The title can hide a restriction their staff label states: "Swimming" is activity_name "Women Ad Only Swim 15:30".
// First match wins, so "Women Ad Only" is "Women only". Men and adults need "only": "Adult Beg 1" is a level, not a rule.
const RESTRICTIONS: [RegExp, string][] = [
  [/\b(women|ladies)\b/i, 'Women only'],
  [/\b(men|male)'?s? only\b/i, 'Men only'],
  [/\b(adults?|ad) only\b/i, 'Adults only'],
];
function restriction(title: string, activity: unknown): string | undefined {
  if (typeof activity !== 'string') return undefined;
  const hits = RESTRICTIONS.filter(([re]) => re.test(activity));
  if (hits.some(([, t]) => t === 'Women only') && hits.some(([, t]) => t === 'Men only')) return undefined; // "Women and Men Only": no single rule
  const hit = hits[0];
  return hit && !hit[0].test(title) ? hit[1] : undefined;
}

// "Pool Closed", "Closure – Holiday", "Sauna (Closed)": judged on title or group, as activity_name can say "Sauna Open" on a closed sauna.
// No other word may follow ("Closed group", "Closure Prep" are sessions) but "for", "due" and "until" may ("Pool closed for maintenance").
// Only drop-in slots count: a bookable session is never a closure.
const CLOSED = /\bclos(ed|ure)\b(?!\s+(?!(?:for|due|until)\b)[a-z])/i;

// Umbrella titles hide the class: "Social Sports" is activity_name "Pickleball Wed 10:00".
const UMBRELLAS = new Set(['social sports', 'pool fitness classes', 'keep active', 'gym class', 'dance', 'circuits', 'yoga', 'cycling', 'pilates']);
function subtitle(title: string, activity: unknown): string | undefined {
  if (!UMBRELLAS.has(title.toLowerCase()) || typeof activity !== 'string') return undefined;
  const name = decode(activity).replace(/\s+/g, ' ').replace(/(?:^|\s+)(?:(?:mon|tue|wed|thu|fri|sat|sun)(?:\b|(?=\d))|\d{1,2}[:.]\d{2}).*$/i, ''); // drop "Wed 10:00"
  return name && name.toLowerCase() !== title.toLowerCase() ? name : undefined;
}

export function normaliseSlot(raw: RawSlot): Slot | null {
  const group = decode(raw.activityGroupName);
  const dropIn = String(raw.capacity) === '-1';
  const closed = dropIn && (CLOSED.test(group) || CLOSED.test(decode(raw.title)));
  const cats = ((raw.category as { slug: string }[] | undefined) ?? []).map((c) => c.slug);
  if (closed && !cats.length && /\bpools?\b/i.test(group)) cats.push('pool'); // "All Pools Closed" comes uncategorised: show it under Swim

  const source = String(raw.data_source);
  const toIso = source === 'gladstone' ? utcIso : londonLocalToUtcIso;
  const spaces = closed ? 0 : dropIn ? null : Math.max(0, Number(raw.availability) || 0); // closed = no room: no Book, hidden by Has spaces

  let book: string | undefined;
  if (spaces !== 0 && source === 'gladstone') {
    const id = String(raw.activity_id ?? '');
    const start = String((raw.slot_reference as { StartDateTime?: string } | undefined)?.StartDateTime ?? '');
    // Untrusted: only a plain id and an ISO time go into the link; anything else gets no Book button.
    if (/^[A-Za-z0-9]+$/.test(id) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?$/.test(start)) book = `${BOOK}${id}?activityDate=${start}`;
  } else if (spaces !== 0 && source === 'roller') {
    book = httpsOnly((raw.roller_checkout as { checkout_link?: string } | undefined)?.checkout_link);
  }

  const post = /^\d+$/.test(String(raw.post_id)) ? DETAILS + raw.post_id : 'https://www.edinburghleisure.co.uk/'; // numeric only: it ends up in hrefs and .ics files
  // Drop-in (active_in_time) post ids mostly 404 upstream (e.g. ?p=6376), so those link to the venue's page.
  const toVenue = source === 'active_in_time' || DEAD_POSTS.has(String(raw.post_id));
  const details = (toVenue && venueById(Number(raw.venuePostId))?.url) || post;
  const label = decode(raw.activity_name);
  // A closure's label often gives the reason the title doesn't: "Pool Closed" is "Closure - Holiday".
  const title = golfTitle(cats, raw.activity_name) ?? (closed && CLOSED.test(label) ? label : decode(raw.title));
  const instructor = typeof raw.activity_instructor === 'string' ? decode(raw.activity_instructor) : '';
  return {
    id: String(raw.id),
    title,
    group,
    venueId: Number(raw.venuePostId),
    venueName: decode(raw.venue_name),
    room: cats.includes('golf') ? '' : decode(raw.location_name), // a golf "room" just repeats the course name
    start: toIso(String(raw.start_time)),
    end: toIso(String(raw.end_time)),
    spaces,
    ...(source === 'gladstone' && !dropIn && /^[A-Za-z0-9]+$/.test(String(raw.activity_id ?? '')) ? { act: String(raw.activity_id) } : {}),
    capacity: dropIn || closed ? null : Number(raw.capacity) || null,
    cats,
    book,
    details,
    instructor: instructor || undefined,
    tag: closed ? undefined : restriction(title, raw.activity_name),
    sub: closed ? undefined : subtitle(title, raw.activity_name),
    closed: closed || undefined,
  };
}
