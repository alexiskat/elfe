import { it, expect, describe } from 'vitest';
import { ics, calPath, googleUrl, outlookUrl } from '../src/ics';
import { venueById } from '../src/venues';
import type { Slot } from '../src/types';

const slot = (o: Partial<Slot> = {}): Slot => ({
  id: '6833283', title: 'Aqua Fit, deep; water', group: '', venueId: 3272, venueName: 'Royal Commonwealth Pool', room: 'Main Pool',
  start: '2026-12-17T10:00:00.000Z', end: '2026-12-17T10:45:00.000Z', spaces: 3, capacity: 20, cats: ['pool'],
  book: 'https://edinburghleisure.gladstonego.cloud/book/calendar/X?activityDate=2026-12-17T10:00:00Z', details: 'https://www.edinburghleisure.co.uk/?p=1', ...o,
});
const now = new Date('2026-12-16T12:00:00Z');

describe('ics', () => {
  const out = ics(slot(), venueById(3272), now);
  const lines = out.split('\r\n');
  it('is a single-event calendar with CRLF line endings', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('BEGIN:VEVENT');
    expect(out.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(out.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });
  it('uses UTC times', () => {
    expect(lines).toContain('DTSTART:20261217T100000Z');
    expect(lines).toContain('DTEND:20261217T104500Z');
    expect(lines).toContain('DTSTAMP:20261216T120000Z');
  });
  it('escapes text and names the place', () => {
    expect(lines).toContain('SUMMARY:Aqua Fit\\, deep\\; water');
    expect(out).toContain('LOCATION:Main Pool\\, Royal Commonwealth Pool\\, Dalkeith Road\\, EH16 5BB');
  });
  it('a stable id, so adding twice updates rather than duplicates', () => {
    expect(lines).toContain('UID:3272-6833283-20261217T100000Z@elfe.cc');
  });
  it('links to booking and says it is unofficial', () => {
    expect(out.replace(/\r\n /g, '')).toContain('DESCRIPTION:Book or check spaces: https://edinburghleisure.gladstonego.cloud/book/calendar/X?activityDate=2026-12-17T10:00:00Z\\nAdded from elfe.cc (unofficial).');
  });
  it('cannot be made to add lines: CR/LF in any value is neutralised', () => {
    const evil = ics(slot({ title: 'a\rATTENDEE:x', details: 'https://x/?p=1\r\nATTENDEE:mailto:x@y', book: undefined }), venueById(3272), now);
    expect(evil.split('\r\n').filter((l) => l.startsWith('ATTENDEE'))).toEqual([]);
    expect(evil.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });
  it('folds lines longer than 75 octets', () => {
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});

describe('online calendars', () => {
  const s = slot();
  const v = venueById(3272);
  it('Google Calendar opens a filled-in event', () => {
    const u = new URL(googleUrl(s, v));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('text')).toBe('Aqua Fit, deep; water');
    expect(u.searchParams.get('dates')).toBe('20261217T100000Z/20261217T104500Z');
    expect(u.searchParams.get('location')).toBe('Main Pool, Royal Commonwealth Pool, Dalkeith Road, EH16 5BB');
    expect(u.searchParams.get('details')).toContain('Book or check spaces: https://edinburghleisure.gladstonego.cloud/');
  });
  it('Outlook opens a filled-in event, personal or work', () => {
    for (const [host, url] of [['outlook.live.com', outlookUrl(s, v, 'personal')], ['outlook.office.com', outlookUrl(s, v, 'work')]] as const) {
      const u = new URL(url);
      expect(u.host).toBe(host);
      expect(u.pathname).toBe('/calendar/0/deeplink/compose');
      expect(u.searchParams.get('rru')).toBe('addevent');
      expect(u.searchParams.get('subject')).toBe('Aqua Fit, deep; water');
      expect(u.searchParams.get('startdt')).toBe('2026-12-17T10:00:00Z');
      expect(u.searchParams.get('enddt')).toBe('2026-12-17T10:45:00Z');
      expect(u.searchParams.get('location')).toBe('Main Pool, Royal Commonwealth Pool, Dalkeith Road, EH16 5BB');
    }
  });
});

it('calPath points at the session by date, venue and id', () => {
  expect(calPath(slot())).toBe('/cal/2026-12-17/3272/6833283.ics');
});
