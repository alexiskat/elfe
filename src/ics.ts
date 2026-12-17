// One session as an iCalendar (RFC 5545) file: opens in Apple Calendar, Google Calendar and Outlook.
import { aboutUrl, BOOK_URL, type Lesson } from './coaching';
import { londonDate } from './time';
import type { Slot, Venue } from './types';

/** "/cal/2026-12-17/3272/6833283.ics": the session's Edinburgh date, venue and id. */
export const calPath = (s: Slot): string => `/cal/${londonDate(new Date(s.start))}/${s.venueId}/${s.id}.ics`;

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261217T100000Z
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
// Last line of defence: no value may start a new line or carry control characters (property injection).
const safe = (line: string) => line.replace(/[\x00-\x1f\x7f]/g, '');

// Lines over 75 octets continue on the next line after a space (RFC 5545 §3.1). Never splits a UTF-8 character.
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const place = (s: Slot, venue?: Venue) => [s.room, venue?.name ?? s.venueName, venue?.address, venue?.postcode].filter(Boolean).join(', ');
const endOf = (s: Slot) => (s.end && s.end > s.start ? s.end : s.start);
const about = (s: Slot) => `Book or check spaces: ${s.book ?? s.details}\nAdded from elfe.cc.`;

/** Google Calendar's "add event" page, filled in. */
export function googleUrl(s: Slot, venue?: Venue): string {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: s.title, dates: `${stamp(s.start)}/${stamp(endOf(s))}`, details: about(s), location: place(s, venue) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Outlook on the web's "new event" page: outlook.live.com for personal accounts, outlook.office.com for work or school. */
export function outlookUrl(s: Slot, venue: Venue | undefined, account: 'personal' | 'work'): string {
  const iso = (t: string) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: s.title, startdt: iso(s.start), enddt: iso(endOf(s)), body: about(s), location: place(s, venue) });
  return `https://${account === 'work' ? 'outlook.office.com' : 'outlook.live.com'}/calendar/0/deeplink/compose?${q}`;
}

export function ics(s: Slot, venue: Venue | undefined, now: Date): string {
  const end = endOf(s);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//elfe.cc//timetable//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${s.venueId}-${s.id}-${stamp(s.start)}@elfe.cc`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(s.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(s.title)}`,
    `LOCATION:${text(place(s, venue))}`,
    `DESCRIPTION:${text(about(s))}`,
    `URL:${s.details}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((l) => fold(safe(l))).join('\r\n') + '\r\n';
}

// Lessons: a class repeats weekly through the term, so its calendar event does too, in Edinburgh local time.
// Built from the class's public fields only (name, venue, times): no teacher data exists on a Lesson.
const TZ = 'Europe/London';
const VTIMEZONE = [
  'BEGIN:VTIMEZONE', `TZID:${TZ}`,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'TZNAME:BST', 'DTSTART:19700329T010000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'TZNAME:GMT', 'DTSTART:19701025T020000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];
export interface Run { date: string; until: string } // lessons.ts nextRun: first date, last day of term
const local = (date: string, hhmm: string) => `${date.replace(/-/g, '')}T${hhmm.replace(':', '')}00`; // 20261217T091500
const weekly = (r: Run) => `RRULE:FREQ=WEEKLY;UNTIL=${r.until.replace(/-/g, '')}T235959Z`;
const lessonPlace = (l: Lesson, venue?: Venue) => [l.venue, venue?.address, venue?.postcode].filter(Boolean).join(', ');
const lessonAbout = (l: Lesson) => `Weekly until the end of term.\nBook or join the waiting list: ${BOOK_URL}\nAbout these classes: ${aboutUrl(l)}\nAdded from elfe.cc.`;

/** "/cal/lesson/7207.ics"; "/google" instead of ".ics" opens Google Calendar. */
export const lessonCalPath = (l: Lesson): string => `/cal/lesson/${l.id}.ics`;

export function lessonGoogleUrl(l: Lesson, r: Run, venue?: Venue): string {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: l.name, dates: `${local(r.date, l.start)}/${local(r.date, l.end)}`, ctz: TZ, recur: weekly(r), details: lessonAbout(l), location: lessonPlace(l, venue) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function lessonIcs(l: Lesson, r: Run, venue: Venue | undefined, now: Date): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//elfe.cc//lessons//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...VTIMEZONE,
    'BEGIN:VEVENT',
    `UID:lesson-${l.id}-${r.date.replace(/-/g, '')}@elfe.cc`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART;TZID=${TZ}:${local(r.date, l.start)}`,
    `DTEND;TZID=${TZ}:${local(r.date, l.end)}`,
    weekly(r),
    `SUMMARY:${text(l.name)}`,
    `LOCATION:${text(lessonPlace(l, venue))}`,
    `DESCRIPTION:${text(lessonAbout(l))}`,
    `URL:${aboutUrl(l)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((x) => fold(safe(x))).join('\r\n') + '\r\n';
}
