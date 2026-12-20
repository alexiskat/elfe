// Alien Rock and Alien Bloc: events (the bouldering league and the like) booked on Bookwhen. Their agenda page
// lists every event (code, title, start); each event's page adds the end time, the venue and spaces left.
// Read by the daily cron: the agenda, then the events of the next 8 days. Their weekly courses
// aren't published anywhere: booked by phone.
import type { Deps } from '../data';
import type { Slot } from '../types';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { addDays, londonDate } from '../time';
import { venueBySlug } from '../venues';
import { page } from './page';
import type { Provider } from './provider';

export const BOOKWHEN = 'https://bookwhen.com/alienbookings';
export const PROVIDER = 'Alien Rock';

export interface BookwhenEvent {
  code: string;   // "ev-sttl2-20270129163000": its start, London time, is in the code
  title: string;
  date: string;   // YYYY-MM-DD
  start: string;  // "HH:MM", London
  end: string;
  venue: 'alien-rock' | 'alien-bloc';
  spaces: number | null;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const text = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&(#39|[a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();

/** Their agenda page → its events, or null when it isn't the shape we know. */
export function parseAgenda(page: string): Omit<BookwhenEvent, 'end' | 'venue' | 'spaces'>[] | null {
  if (!page.includes('data-hook="agenda_list_item"')) return page.includes('agenda_list') ? [] : null;
  const out = [];
  for (const row of page.split('data-hook="agenda_list_item"').slice(1)) { // one row each, so a broken row can't borrow the next one's title
    const m = row.match(/^[^>]*data-event="(ev-[a-z0-9]+-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d{2})"[\s\S]*?class="summary">([\s\S]*?)<\/td>/);
    const title = m ? text(m[7]) : '';
    if (m && title) out.push({ code: m[1], title, date: `${m[2]}-${m[3]}-${m[4]}`, start: `${m[5]}:${m[6]}` });
  }
  return out;
}

const to24 = (h: string, m: string | undefined, ap: string) => `${String((+h % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0)).padStart(2, '0')}:${m ?? '00'}`;

/** An event's page → its end time, which wall, and spaces left (null when it doesn't say). */
export function parseEvent(page: string): Pick<BookwhenEvent, 'end' | 'venue' | 'spaces'> | null {
  const span = page.match(/class="time_span">\s*\d{1,2}(?::\d{2})?\s*(?:[ap]m)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*([ap]m)/i); // "4:30pm – 7pm", "12 – 2pm"
  if (!span) return null;
  const head = text(page.slice(0, page.indexOf('left_column') > 0 ? page.indexOf('left_column') : undefined));
  const left = head.match(/(\d+)\s+spaces?\s+available/i);
  return {
    end: to24(span[1], span[2], span[3]),
    venue: /alien bloc|dunedin/i.test(head) ? 'alien-bloc' : 'alien-rock',
    spaces: left ? +left[1] : /sold out|fully booked/i.test(head) ? 0 : null,
  };
}

/** One date's events as sessions. Spaces are up to a day old, so every event is "Check with venue" with a Book link, even one that was full. */
export function bookwhenSlots(events: BookwhenEvent[], date: string): Slot[] {
  return events.filter((e) => e.date === date && realLocal(`${date} ${e.start}`) && realLocal(`${date} ${e.end}`)).map((e) => {
    const v = venueBySlug(e.venue)!;
    return {
      id: e.code, title: e.title, group: 'Climbing', venueId: v.postId, venueName: v.name, room: '',
      start: londonLocalToUtcIso(`${date} ${e.start}:00`), end: londonLocalToUtcIso(`${date} ${e.end}:00`),
      spaces: null, capacity: null, cats: /\b(kids?|junior|youth)\b/i.test(e.title) ? ['climbing', 'kids-family'] : ['climbing'],
      book: `${BOOKWHEN}/e/${e.code}`, details: `${BOOKWHEN}/e/${e.code}`, provider: PROVIDER, ask: true as const,
    };
  });
}

const MAX_EVENTS = 12; // event pages read per run: the next 8 days rarely have more than a handful

/** Alien Rock's events of the next 8 days: the agenda, then each event's page. null on any failure. */
async function fetchAlien(deps: Deps): Promise<BookwhenEvent[] | null> {
  const agenda = await page(deps, BOOKWHEN);
  const list = agenda ? parseAgenda(agenda) : null;
  if (!list) return null;
  const today = londonDate(deps.now()), last = addDays(today, 8);
  const out: BookwhenEvent[] = [];
  const soon = list.filter((x) => x.date >= today && x.date <= last);
  // shortcut: past 12 events in 8 days the latest are dropped without a stale warning; they post ~4 a term
  if (soon.length > MAX_EVENTS) console.warn(`elfe: Alien Rock has ${soon.length} events this week; reading ${MAX_EVENTS}`);
  for (const e of soon.slice(0, MAX_EVENTS)) {
    const html = await page(deps, `${BOOKWHEN}/e/${e.code}`);
    const more = html ? parseEvent(html) : null;
    if (!more) return null;
    out.push({ ...e, ...more });
  }
  return out; // [] is a real answer: no events this week
}

export const ALIEN: Provider<BookwhenEvent[]> = {
  name: PROVIDER, venues: ['alien-rock', 'alien-bloc'], activities: ['climb'], method: 'daily', cost: 0,
  daily: { row: 'alien', cron: '0 5 * * *', cost: 1 + MAX_EVENTS + 1, refresh: fetchAlien }, // agenda, event pages, the write
  sessions: async (dates, _deps, events) => ({ slots: dates.flatMap((d) => bookwhenSlots(events ?? [], d)), stale: false }),
};
