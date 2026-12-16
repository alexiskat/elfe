// One session as an iCalendar (RFC 5545) file: opens in Apple Calendar, Google Calendar and Outlook.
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

export function ics(s: Slot, venue: Venue | undefined, now: Date): string {
  const place = [s.room, venue?.name ?? s.venueName, venue?.address, venue?.postcode].filter(Boolean).join(', ');
  const end = s.end && s.end > s.start ? s.end : s.start;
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
    `LOCATION:${text(place)}`,
    `DESCRIPTION:${text(`Book or check spaces: ${s.book ?? s.details}\nAdded from elfe.cc (unofficial).`)}`,
    `URL:${s.details}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map((l) => fold(safe(l))).join('\r\n') + '\r\n';
}
