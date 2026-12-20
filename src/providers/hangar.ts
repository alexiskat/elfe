// The Climbing Hangar Edinburgh: its location page carries a weekly timetable as HTML (Monday to Sunday tabs).
// It changes rarely ("our standard monthly timetable"), so the daily cron reads it once and each
// request turns the weekly pattern into dated sessions. Spaces aren't published: every session is "Check with venue".
import type { Slot } from '../types';
import { londonLocalToUtcIso, realLocal } from '../normalise';
import { venueBySlug } from '../venues';
import { page } from './page';
import type { Provider } from './provider';

export const HANGAR_URL = 'https://www.theclimbinghangar.com/locations/edinburgh';
export const PROVIDER = 'The Climbing Hangar';
const venue = () => venueBySlug('climbing-hangar-edinburgh')!;

export interface WeeklySession {
  day: number;    // 0 = Sunday … 6 = Saturday
  title: string;
  start: string;  // "HH:MM", local
  end: string;
  kids: boolean;
  firstOfMonth?: true; // "Join us on the first Friday of the month"
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const text = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&(#39|[a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();
const TIME = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/;
const pad = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

/**
 * Their page → the weekly sessions, or null when it isn't the shape we know (so the last good copy stays).
 * Each day tab ends with the same "no events of this type" paragraph, which splits the days.
 */
export function parseHangar(page: string): WeeklySession[] | null {
  const at = page.indexOf('id="calendar-switcher" class="f-switcher"');
  if (at < 0) return null;
  const kinds = new Map([...page.matchAll(/<option value="(\d+)">([^<]*)<\/option>/g)].map((m) => [m[1], text(m[2])]));
  const days = page.slice(at).split(/<p class="empty"[^>]*>[^<]*<\/p>\s*<\/li>/).slice(0, 7);
  if (days.length !== 7) return null;
  const out: WeeklySession[] = [];
  days.forEach((d, i) => {
    for (const m of d.matchAll(/data-event="(\d+)"[\s\S]*?<h6>([\s\S]*?)<\/h6>\s*<p>([\s\S]*?)<\/p>([\s\S]*?)(?=data-event="|$)/g)) {
      const title = text(m[2]), time = text(m[3]).match(TIME), about = text(m[4]);
      if (!title || !time) continue;
      out.push({
        day: MON_FIRST[i], title, start: pad(time[1], time[2]), end: pad(time[3], time[4]),
        kids: /kid/i.test(kinds.get(m[1]) ?? '') || /\b(kids?|junior|youth)\b/i.test(title),
        ...(/first \w+day of (the|each) month/i.test(about) ? { firstOfMonth: true as const } : {}),
      });
    }
  });
  return out;
}

/** The weekly pattern's sessions on one date (YYYY-MM-DD). */
export function hangarSlots(week: WeeklySession[], date: string): Slot[] {
  const d = new Date(date + 'T00:00:00Z');
  const v = venue();
  return week
    .filter((w) => w.day === d.getUTCDay() && (!w.firstOfMonth || d.getUTCDate() <= 7) && realLocal(`${date} ${w.start}`) && realLocal(`${date} ${w.end}`))
    .map((w) => ({
      id: `tch-${w.start.replace(':', '')}-${w.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      title: w.title, group: 'Climbing', venueId: v.postId, venueName: v.name, room: '',
      start: londonLocalToUtcIso(`${date} ${w.start}:00`), end: londonLocalToUtcIso(`${date} ${w.end}:00`),
      spaces: null, capacity: null, cats: w.kids ? ['climbing', 'kids-family'] : ['climbing'],
      book: `${HANGAR_URL}#calendar`, details: HANGAR_URL, provider: PROVIDER, ask: true as const,
    }));
}

export const HANGAR: Provider<WeeklySession[]> = {
  name: PROVIDER, venues: ['climbing-hangar-edinburgh'], activities: ['climb'], method: 'daily', cost: 0,
  daily: {
    row: 'hangar', cron: '0 5 * * *', cost: 2, // the page, the write
    refresh: async (deps) => {
      const html = await page(deps, HANGAR_URL);
      const week = html ? parseHangar(html) : null;
      return week?.length ? week : null; // an empty week is a layout we don't read, not a closed wall
    },
  },
  sessions: async (dates, _deps, week) => ({ slots: dates.flatMap((d) => hangarSlots(week ?? [], d)), stale: false }),
};
