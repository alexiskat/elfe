import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Deps } from '../src/data';
import { bookwhenSlots, parseAgenda, parseEvent, type BookwhenEvent } from '../src/providers/bookwhen';
import { edenSlots } from '../src/providers/eden';
import { hangarSlots, parseHangar } from '../src/providers/hangar';
import { cleanTitle, forKids, parseEden, type EdenClass } from '../scripts/eden';
import { HOURS, hoursOn, openDuring, parseRanges } from '../src/providers/hours';
import { CRON_SOURCES, dailyCosts, otherLessons, PROVIDERS, providerDays, providersCost, refreshDaily } from '../src/providers';
import { sourcesPage } from '../src/render/pages';
import { normaliseCourses, normaliseSnow, snowSlots, upcomingCourses } from '../src/providers/snow';
import { classIds, normaliseOriam, ORIAM_BOOK, oriamSlots } from '../src/providers/oriam';
import { AQUADASH, AQUADASH_BOOK, normaliseAquadash } from '../src/providers/aquadash';
import { parseCraiglockhart, pickleballLessons, simulatorSlots } from '../src/providers/craiglockhart';
import { EICA_BOOK, eicaSlots, parseEica } from '../src/providers/eica';
import { TEAMS, teamSlots } from '../src/providers/teams';
import { softPlaySlots } from '../src/providers/softplay';
import { openRow } from '../src/render/open';
import { venueBySlug, venues } from '../src/venues';
import { realLocal } from '../src/normalise';
import { fetchPlan, parseView, serverDayCount } from '../src/view';
import timetable from './fixtures/snow-timetable.json';
import courses from './fixtures/snow-courses.json';
import oriamSessions from './fixtures/oriam-sessions.json';
import oriamActivities from './fixtures/oriam-activities.json';
import aquadash from './fixtures/aquadash.json';
import craiglockhart from './fixtures/craiglockhart.json';
import eica from './fixtures/eica.json';

// The Hangar's page, cut down to the shape parseHangar reads: an event-type filter and seven day tabs, Monday first.
const ev = (kind: string, title: string, time: string, about = 'A session.') =>
  `<div class="f-grid" data-event="${kind}"><div class="panel-calendar-title match"><h6>${title}</h6><p>${time}</p></div><div class="panel-calendar-content-inner"><p>${about}</p></div></div>`;
const empty = '<p class="empty">There are currently no events of this type on this day..</p></li>';
const HANGAR = `<select id="filter-event-type"><option value="All events">All events</option><option value="1633">Socials</option><option value="1638">Kids&#39; session</option></select>
<ul id="calendar-switcher" class="f-switcher">
<li>${ev('1638', 'Squad', '17:00 - 19:00')}${empty}
<li>${empty}
<li>${empty}
<li>${ev('1633', 'Hangar Women Rock', '18:00 - 19:30')}${empty}
<li>${ev('1633', 'Fri-Gay', '18:00 - 19:00', 'Open to all abilities. Join us on the first Friday of the month.')}${empty}
<li>${ev('1638', 'Squad', '9:30 - 11:30')}${empty}
<li>${empty}
</ul>`;

// Alien Rock's Bookwhen pages, cut down to what parseAgenda and parseEvent read.
const row = (code: string, title: string) =>
  `<tr data-hook="agenda_list_item" data-event="${code}" data-tickets="x" class="clickable"><td class="dom"> 29 </td><td class="duration"><span class="time_span">4:30pm</span></td><td class="summary"> <button type="button">${title}</button> </td></tr>`;
const AGENDA = `<table id="agenda_list" class="agenda_list"><tbody data-area="agenda_list_rows">
${row('ev-sttl2-20270129163000', '#3 January comp')}${row('ev-slevk-20270129193000', '#3 January &amp; more')}</tbody></table>`;
const EVENT = `<h1> #3 January comp </h1><div class="event_header_info"> Friday, 29 January &#39;27 &nbsp; <span class="time_span">4:30pm – 7pm <span class="timezone_label">GMT</span></span></div>
<div class="event_header_info"> alien bloc, 23 Dunedin Street, Edinburgh </div><div class="event_header_info"><span>96 spaces available</span></div><div class="left_column">Other comps: 3 spaces available</div>`;

it('has festive closures for the climbing walls', () => {
  const at = (slug: string, date: string) => hoursOn(HOURS.find((h) => h.slug === slug)!, date);
  expect(at('alien-rock', '2026-12-26')).toEqual([]);
  expect(at('alien-bloc', '2026-12-26')).toEqual([[600, 1140]]);
  expect(at('alien-rock', '2026-12-24')).toEqual([[600, 1140]]);
  for (const slug of ['climbing-hangar-edinburgh', 'eden-rock-edinburgh']) for (const d of ['2026-12-25', '2026-12-26', '2027-01-01']) expect(at(slug, d)).toEqual([]);
});

it('realLocal accepts only real local times', () => {
  expect(realLocal('2026-12-25 10:00')).toBe(true);
  expect(realLocal('2026-12-25T23:59:59')).toBe(true);
  expect(realLocal('2028-02-29 10:00')).toBe(true);
  for (const bad of ['2026-02-31 10:00', '2027-02-29 10:00', '2026-12-25 24:00', '2026-13-01 10:00', '2026-12-25', 'soon']) expect(realLocal(bad), bad).toBe(false);
});

describe('Alien Rock (Bookwhen)', () => {
  it('reads the agenda: code, title, London date and start', () => {
    expect(parseAgenda(AGENDA)).toEqual([
      { code: 'ev-sttl2-20270129163000', title: '#3 January comp', date: '2027-01-29', start: '16:30' },
      { code: 'ev-slevk-20270129193000', title: '#3 January & more', date: '2027-01-29', start: '19:30' },
    ]);
    expect(parseAgenda('<table id="agenda_list"></table>')).toEqual([]); // no events: a real answer
    expect(parseAgenda('<html>maintenance</html>')).toBeNull();
    const broken = AGENDA.replace(/(data-event="ev-sttl2[^>]*>[\s\S]*?)class="summary"/, '$1class="other"');
    expect(parseAgenda(broken)!.map((e) => [e.code, e.title])).toEqual([['ev-slevk-20270129193000', '#3 January & more']]);
  });
  it('reads an event: end time, which wall, spaces from its header only', () => {
    expect(parseEvent(EVENT)).toEqual({ end: '19:00', venue: 'alien-bloc', spaces: 96 });
    expect(parseEvent(EVENT.replace('alien bloc, 23 Dunedin Street', 'Alien Rock, 8 Pier Place').replace('96 spaces available', 'Sold out'))).toEqual({ end: '19:00', venue: 'alien-rock', spaces: 0 });
    expect(parseEvent('<h1>No time here</h1>')).toBeNull();
    expect(parseEvent(EVENT.replace('4:30pm – 7pm', '12 – 2pm'))).toMatchObject({ end: '14:00' }); // no am/pm on the start
  });
  it('makes "Check with venue" sessions in UTC with a Book link, even when they were full a day ago', () => {
    const e: BookwhenEvent = { code: 'ev-a-20270129163000', title: 'Comp', date: '2027-01-29', start: '16:30', end: '19:00', venue: 'alien-bloc', spaces: 96 };
    const [s] = bookwhenSlots([e, { ...e, date: '2027-01-30' }], '2027-01-29');
    expect(s).toMatchObject({ start: '2027-01-29T16:30:00.000Z', end: '2027-01-29T19:00:00.000Z', ask: true, spaces: null, provider: 'Alien Rock', venueId: venueBySlug('alien-bloc')!.postId });
    const [full] = bookwhenSlots([{ ...e, spaces: 0 }], '2027-01-29');
    expect(full).toMatchObject({ spaces: null, ask: true, book: 'https://bookwhen.com/alienbookings/e/ev-a-20270129163000' });
    expect(bookwhenSlots([{ ...e, end: '25:00' }], '2027-01-29')).toEqual([]); // "13pm", say: skipped, not a crash
  });
});

// One Eden Rock booking-calendar page, cut down to the warm-up data parseEden reads.
const edenPage = (svc: Record<string, unknown>) =>
  `<script type="application/json" id="wix-warmup-data">${JSON.stringify({ appsWarmupData: { '13d21c63-b5ec-5912-8397-c3a5ddb27a97': { 'x_queryServices-{}': { services: [svc] } } } })}</script>`;
const SVC = {
  type: 'CLASS', name: 'Monday Adult Improver Sessions -2hours', description: 'Intermediate\n07/12/26 Overhangs\n04/01/27 Dynamic\n11/01/27 Project',
  locations: [{ calculatedAddress: { postalCode: 'EH20 9TB' } }],
  schedule: { firstSessionStart: '2026-02-09T19:00:00.000Z', lastSessionEnd: '2027-02-08T21:00:00.000Z', availabilityConstraints: { sessionDurations: [120] } },
};

describe('Eden Rock (Wix snapshot)', () => {
  it('reads an Edinburgh class: London weekday and time, series dates, listed dates', () => {
    expect(parseEden('monday-adult', edenPage(SVC))).toEqual({
      slug: 'monday-adult', title: 'Adult Improver Sessions', day: 1, start: '19:00', end: '21:00',
      from: '2026-02-09', until: '2027-02-08', dates: ['2026-12-07', '2027-01-04', '2027-01-11'], kids: false,
    });
  });
  it('falls back to the last session for the length, in summer time too', () => {
    const svc = { ...SVC, name: 'Saturday Mini Rockers (5-7years)', description: '', schedule: { firstSessionStart: '2026-06-06T09:00:00.000Z', lastSessionEnd: '2026-12-19T11:00:00.000Z', availabilityConstraints: { sessionDurations: [] } } };
    expect(parseEden('mini', edenPage(svc))).toMatchObject({ day: 6, start: '10:00', end: '11:00', kids: true });
  });
  it('skips other centres, appointments and pages it does not know', () => {
    expect(parseEden('x', edenPage({ ...SVC, locations: [{ calculatedAddress: { postalCode: 'CA1 3NQ' } }] }))).toBeNull();
    expect(parseEden('x', edenPage({ ...SVC, type: 'APPOINTMENT' }))).toBeNull();
    expect(parseEden('x', '<html></html>')).toBeNull();
  });
  it('tidies titles and finds kids classes', () => {
    expect(cleanTitle('Sunday ERBA Level 1 (7-12years)')).toBe('ERBA Level 1 (7-12years)');
    expect(cleanTitle('Adult Group Induction (Edinburgh)')).toBe('Adult Group Induction');
    expect(forKids('Junior Taster (10-14years)')).toBe(true);
    expect(forKids('Adult Group Induction (Edinburgh)')).toBe(false);
    expect(forKids('Parent & Toddler Class (3-4 years)')).toBe(true);
  });
  it('lists a class on its weekday within the series, and only on listed dates when there are some', () => {
    const c: EdenClass = { slug: 's', title: 'T', day: 1, start: '19:00', end: '21:00', from: '2026-02-09', until: '2027-02-08', dates: ['2027-01-04'], kids: false };
    expect(edenSlots('2027-01-04', [c])).toMatchObject([{ start: '2027-01-04T19:00:00.000Z', ask: true, provider: 'Eden Rock', book: 'https://www.edenrockclimbing.com/booking-calendar/s' }]);
    expect(edenSlots('2026-12-28', [c])).toEqual([]); // a Monday off their list (Christmas)
    expect(edenSlots('2026-12-28', [{ ...c, dates: undefined }])).toHaveLength(1);
    expect(edenSlots('2027-02-15', [{ ...c, dates: undefined }])).toEqual([]); // after the series
    expect(edenSlots('2027-01-04', [{ ...c, end: '25:00' }])).toEqual([]);
  });
});

describe('Climbing Hangar', () => {
  const week = parseHangar(HANGAR)!;
  it('skips a stored session whose time is not a real time', () => {
    expect(hangarSlots([{ day: 1, title: 'Bad', start: '99:00', end: '19:00', kids: false }], '2026-12-21')).toEqual([]);
  });
  it('reads the weekly sessions, their day, time and whether they are for kids', () => {
    expect(week).toEqual([
      { day: 1, title: 'Squad', start: '17:00', end: '19:00', kids: true },
      { day: 4, title: 'Hangar Women Rock', start: '18:00', end: '19:30', kids: false },
      { day: 5, title: 'Fri-Gay', start: '18:00', end: '19:00', kids: false, firstOfMonth: true },
      { day: 6, title: 'Squad', start: '09:30', end: '11:30', kids: true },
    ]);
  });
  it('gives up on a page that is not the shape it knows', () => {
    expect(parseHangar('<html>Maintenance</html>')).toBeNull();
    expect(parseHangar('<ul id="calendar-switcher" class="f-switcher"><li>' + empty)).toBeNull();
  });
  it('turns the week into dated sessions: no spaces published, so "Check with venue"', () => {
    const [s] = hangarSlots(week, '2026-12-21'); // a Monday
    expect(s).toMatchObject({
      title: 'Squad', start: '2026-12-21T17:00:00.000Z', end: '2026-12-21T19:00:00.000Z', spaces: null, ask: true,
      cats: ['climbing', 'kids-family'], provider: 'The Climbing Hangar', venueId: venueBySlug('climbing-hangar-edinburgh')!.postId,
    });
    expect(hangarSlots(week, '2027-07-05')[0].start).toBe('2027-07-05T16:00:00.000Z'); // BST
  });
  it('keeps a first-Friday session to the first Friday', () => {
    expect(hangarSlots(week, '2027-01-01').map((s) => s.title)).toEqual(['Fri-Gay']);
    expect(hangarSlots(week, '2027-01-08')).toEqual([]);
  });
});

describe('Midlothian Snowsports timetable', () => {
  const slots = normaliseSnow(timetable);
  it('turns their rows into sessions with spaces, London time to UTC', () => {
    expect(slots.map((s) => s.title)).toEqual(['Alpine Coaster 3 Ride Ticket', 'Snowsports Tubing Runs', 'Adult Open Coaching', 'Alpine Coaster Use']);
    expect(slots[2]).toMatchObject({
      id: '1767667', start: '2026-12-21T09:30:00.000Z', end: '2026-12-21T11:00:00.000Z', spaces: 26, capacity: 30,
      cats: ['snowsports'], provider: 'Midlothian Council', venueName: 'Midlothian Snowsports Centre',
    });
    expect(slots[0]).toMatchObject({ spaces: 0, book: undefined }); // full: no Book button
    expect(slots[0].ask).toBeUndefined();
    const { AvailableSlots: _, ...noFigure } = timetable.Results[2];
    expect(normaliseSnow({ Results: [noFigure] })[0]).toMatchObject({ spaces: null, ask: true }); // "Check with venue", not "Drop in"
    expect(slots[2].book).toMatch(/^https:\/\/midlothian\.legendonlineservices\.co\.uk\//);
    expect(JSON.stringify(slots)).not.toMatch(/instructor/i);
  });
  it('tags a session for under-16s (their ages are in months) as kids', () => {
    const kid = normaliseSnow({ Results: [{ ...timetable.Results[0], AgeStart: 48, AgeEnd: 144 }] });
    expect(kid[0].cats).toEqual(['snowsports', 'kids-family']);
  });
  it('skips malformed rows and survives junk', () => {
    expect(normaliseSnow({ Results: [{ ResourceScheduleId: 1, ActivityName: 'x', start: 'soon', end: 'later' }, null] })).toEqual([]);
    expect(normaliseSnow(null)).toEqual([]);
    // digits that aren't a time would throw in the UTC conversion and take every page down
    expect(normaliseSnow({ Results: [{ ...timetable.Results[0], start: '2026-12-25T99:00:00' }, { ...timetable.Results[0], end: '2026-13-01T10:00' }] })).toEqual([]);
  });
});

describe('Midlothian Snowsports courses', () => {
  const all = normaliseCourses(courses);
  it('keeps their own centre only, as lessons with a negative id, age group and next session', () => {
    expect(all).toHaveLength(3); // the Danderhall row leaks through their filter
    expect(all[0]).toMatchObject({
      id: -19206, name: 'Adult Ski Beginner Plus', sport: 'snowsports', age: 'adult', day: 0, start: '14:00', end: '16:00',
      spaces: 4, starts: '2027-01-10', note: '4 sessions from Sun 10 Jan', provider: 'Midlothian Council', venueSlug: 'midlothian-snowsports-centre',
    });
  });
  it('shows each class (name, day, time) once: its soonest block still to come', () => {
    const later = { ...all[0], id: -1, starts: '2027-03-07' };
    const past = { ...all[1], id: -2, starts: '2026-12-01' };
    const kids = { ...all[0], id: -3, age: 'junior' as const }; // same name, day and time, another age group: both stay
    expect(upcomingCourses([later, ...all, past, kids], '2026-12-20').map((l) => l.id)).toEqual([-19206, -18779, -18938, -3]);
    expect(upcomingCourses(all, '2027-01-12').map((l) => l.id)).toEqual([-18938]);
  });
  it('lists a multi-day course once, on its next session\'s weekday and time', () => {
    const twice = normaliseCourses({ Data: [{ ...courses.Data[0], DaysOfWeek: [0, 4], NextSessionStartDate: '2027-01-14T18:00:00' }] });
    expect(twice.map((l) => [l.day, l.start])).toEqual([[4, '18:00']]); // Thursday
  });
});

describe('opening hours', () => {
  const rock = HOURS.find((h) => h.slug === 'alien-rock')!;
  const hillend = HOURS.find((h) => h.slug === 'midlothian-snowsports-centre')!;
  it('reads ranges, weekdays and exceptions', () => {
    expect(parseRanges('09:30-13:30,14:30-19:00')).toEqual([[570, 810], [870, 1140]]);
    expect(hoursOn(rock, '2026-12-21')).toEqual([[600, 1320]]); // Monday
    expect(hoursOn(rock, '2026-12-20')).toEqual([[600, 1140]]); // Sunday
    expect(hoursOn(hillend, '2026-12-25')).toEqual([]);
    expect(hoursOn(hillend, '2026-12-28')).toEqual([[840, 1260]]);
  });
  it('knows whether a venue is open in a window', () => {
    expect(openDuring([[600, 1320]], 1320, 1440)).toBe(false);
    expect(openDuring([[600, 1320]], 1260, 1440)).toBe(true);
  });
  it('every entry is a venue, with 7 days of well-formed hours', () => {
    for (const h of HOURS) {
      expect(venueBySlug(h.slug), h.slug).toBeDefined();
      expect(h.week).toHaveLength(7);
      for (const d of [...h.week, ...Object.values(h.except ?? {})]) expect(d).toMatch(/^(|\d\d:\d\d-\d\d:\d\d(,\d\d:\d\d-\d\d:\d\d)*)$/);
    }
  });
});

describe('the open row', () => {
  const now = new Date('2026-12-21T21:30:00Z'); // Monday 21:30 in Edinburgh
  const v = (q: string) => parseView('/', new URLSearchParams(q), now)!;
  it('lists the climbing walls for Climb, saying which are shut now', () => {
    const row = String(openRow('2026-12-21', v('what=climb'), now));
    expect(row).toContain('Turn up while open');
    expect(row).toMatch(/Alien Rock<\/a>[\s\S]*10:00–22:00[\s\S]*Open now/);
    expect(row).toMatch(/E\.I\.C\.A\. Ratho<\/a> <span class="open__what">Climbing<\/span>[\s\S]*Closed now/); // shuts at 21:00 on Mondays
    expect(row).not.toContain('Snowsports');
    expect(row).toContain('Hours checked 20 Dec');
  });
  it('says closed, in words, on a closed day', () => {
    expect(String(openRow('2026-12-25', v('what=snow'), now))).toMatch(/Midlothian Snowsports Centre[\s\S]*open__item--closed[\s\S]*|open__item--closed[\s\S]*Midlothian Snowsports Centre[\s\S]*>Closed</);
  });
  it('dims venues closed in the picked hours', () => {
    expect(String(openRow('2026-12-22', v('what=climb&from=6&to=9'), now))).not.toContain('Open now');
    expect(String(openRow('2026-12-22', v('what=climb&from=6&to=9'), now))).toContain('Closed at that time');
  });
  it('shows nothing for other activities, kids, or other venues', () => {
    expect(openRow('2026-12-22', v('what=swim'), now)).toBe('');
    expect(openRow('2026-12-22', v('what=climb&who=kids'), now)).toBe('');
    expect(openRow('2026-12-22', v('what=gym&venue=royal-commonwealth-pool'), now)).toBe('');
    expect(openRow('2026-12-22', v('what=climb&venue=royal-commonwealth-pool'), now)).toBe('');
    expect(String(openRow('2026-12-22', v('what=all&venue=alien-bloc'), now))).toContain('Alien Bloc');
  });
});

it('lists soft play hours under All and Kids, and shuts Clambers early on Tuesdays for the ASN session', () => {
  const now = new Date('2027-01-04T09:00:00Z');
  const row = (date: string, q: string) => String(openRow(date, parseView('/', new URLSearchParams(q), now)!, now));
  const kids = row('2027-01-05', 'what=all&who=kids');
  for (const n of ['Clambers', 'Tumbles', 'Scrambles']) { expect(kids).toContain(`${n} soft play`); expect(row('2027-01-05', 'what=all')).toContain(`${n} soft play`); }
  expect(kids).not.toContain('Alien Rock');
  expect(kids).toContain('09:00–15:30');
  expect(row('2027-01-02', 'what=all&who=kids&venue=tumbles-at-portobello')).toContain('Closed');
});

it('lists ASN Soft Play on Tuesdays only, with no Book button to offer', () => {
  expect(softPlaySlots('2027-01-05')).toMatchObject([{ title: 'ASN Soft Play', start: '2027-01-05T16:00:00.000Z', end: '2027-01-05T17:00:00.000Z', cats: ['kids-family'] }]);
  expect(softPlaySlots('2027-01-05')[0].book).toBeUndefined();
  expect(softPlaySlots('2027-07-06')[0].start).toBe('2027-07-06T15:00:00.000Z'); // summer time
  expect(softPlaySlots('2027-01-06')).toEqual([]);
});

describe('Craiglockhart extras (Roller)', () => {
  const sessions = parseCraiglockhart(craiglockhart)!; // the simulator on Mon 4 Jan, the courses on Mon 4 and Wed 6 Jan
  it('lists the simulator hours that are free, under Golf', () => {
    const all = craiglockhart.find((p) => p.id === '1092905')!.sessions;
    const slots = simulatorSlots(sessions, '2027-01-04');
    expect(slots).toHaveLength(all.filter((s) => s.capacityRemaining! > 0).length);
    expect(slots.length).toBeLessThan(all.length); // 13:00 was booked
    expect(slots[0]).toMatchObject({ title: 'Golf Simulator', start: '2027-01-04T09:00:00.000Z', spaces: null, ask: true, cats: ['golf'] });
    expect(simulatorSlots(sessions, '2027-01-05')).toEqual([]);
  });
  it('lists each pickleball course once per weekday and time, full or not, until its last known session', () => {
    const lessons = pickleballLessons(sessions, '2027-01-01');
    expect(lessons.filter((l) => l.name === 'New to Pickleball').map((l) => [l.day, l.start, l.note])).toEqual([
      [1, '11:00', '4-week course, next session Mon 4 Jan'], [1, '19:00', '4-week course, next session Mon 4 Jan'],
      [3, '11:00', '4-week course, next session Wed 6 Jan'], [3, '19:00', '4-week course, next session Wed 6 Jan'],
    ]);
    expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length);
    expect(lessons.every((l) => l.sport === 'pickleball' && l.age === 'adult' && l.spaces === null)).toBe(true);
    expect(pickleballLessons(sessions, '2027-01-05').every((l) => l.day === 3)).toBe(true);
  });
  it('treats an answer without any of its products as a failure, and skips malformed sessions', () => {
    expect(parseCraiglockhart([{ id: '1', sessions: [] }])).toBeNull();
    expect(parseCraiglockhart('no')).toBeNull();
    expect(parseCraiglockhart([{ id: '1092905', sessions: [{ date: 'x', startTime: '09:00', endTime: '10:00' }, null] }])).toEqual([]);
  });
});

describe('fetch plan with other providers', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const v = (q: string) => parseView('/', new URLSearchParams(q), now)!;
  const names = (q: string) => fetchPlan(v(q)).providers.map((p) => p.name);
  it('asks other providers only for their activities or venues', () => {
    expect(fetchPlan(v('what=climb')).main).toBe(true); // EICA Ratho is Edinburgh Leisure's
    expect(names('what=climb')).toEqual(['The Climbing Hangar', 'Alien Rock', 'EICA Ratho climbing', 'Eden Rock']);
    expect(fetchPlan(v('what=snow'))).toMatchObject({ main: false, ids: [] });
    expect(names('what=snow')).toEqual(['Midlothian Council']);
    expect(names('what=fitness')).toEqual(['Oriam']);
    expect(names('what=swim')).toEqual(['AquaDash']);
    expect(names('what=snow&venue=royal-commonwealth-pool')).toEqual([]);
    expect(fetchPlan(v('what=all&venue=alien-rock'))).toMatchObject({ main: false, ids: [] });
    expect(names('what=all&venue=alien-rock')).toEqual(['Alien Rock']);
  });
  it('leaves room for them in the subrequest budget', () => {
    expect(serverDayCount(v('what=all&days=mon,tue,wed,thu,fri,sat,sun'))).toBe(1); // (50 - 13) / 26: 13 = every provider's cost (5 + 6) + 1 daily read + the booking site's cookie; 26 = 22 + AquaDash's 4
    expect(serverDayCount(v('what=snow&days=mon,tue,wed,thu,fri,sat,sun'))).toBe(7);
  });
});

// A D1 stand-in: one table, the two statements providers/index.ts runs (a read binds names, a write name/at/body).
function fakeDb(rows: Record<string, { fetched_at: string; body: string }> = {}) {
  const reads = { n: 0 };
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: string[]) => ({
        all: async () => { reads.n++; return { results: args.filter((n) => rows[n]).map((n) => ({ name: n, ...rows[n] })) }; },
        run: async () => { rows[args[0]] = { fetched_at: args[1], body: args[2] }; },
      }),
      sql,
    }),
  };
  return { db: db as unknown as D1Database, rows, reads };
}

const memCache = () => {
  const store = new Map<string, Response>();
  return { match: async (k: string) => store.get(String(k))?.clone(), put: async (k: string, r: Response) => { store.set(String(k), r.clone()); } } as unknown as Cache;
};

afterEach(() => vi.useRealTimers());

describe('team sports (hand-kept)', () => {
  const titles = (date: string) => teamSlots(date).map((s) => `${s.provider}: ${s.title}`);
  it('puts each weekly session on its weekday, in London time, as "Check with venue" with their page to join', () => {
    const tue = teamSlots('2027-01-05');
    expect(tue).toHaveLength(1);
    expect(tue[0]).toMatchObject({ title: 'Walking Football', tag: 'Over 50s', spaces: null, ask: true, cats: ['team-sports'], start: '2027-01-05T13:00:00.000Z', book: 'https://www.heartsfc.co.uk/pages/walking-football' });
    expect(teamSlots('2027-07-07').find((s) => s.provider === 'Galaxy Scotland')!.start).toBe('2027-07-07T17:30:00.000Z'); // 18:30 BST
  });
  it('keeps to seasons and first dates', () => {
    expect(titles('2026-12-24')).toEqual([]); // Thursday walking football: March to October only
    expect(titles('2027-03-04')).toEqual(['Heart of Midlothian FC: Walking Football']);
    expect(titles('2026-12-23')).toEqual(['Galaxy Scotland: Touch Rugby']); // Footy Addicts are back on 6 Jan
    expect(titles('2027-01-06')).toEqual(['Galaxy Scotland: Touch Rugby', 'Footy Addicts: 7-a-side Football']);
  });
  it('has real venues, calendar-safe ids, their pages and a checked date, and no contact details', () => {
    for (const t of TEAMS) {
      expect(venueBySlug(t.venue), t.slug).toBeTruthy();
      expect(t.slug).toMatch(/^[\w-]+$/);
      expect(t.url).toMatch(/^https:\/\//);
      expect(t.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(JSON.stringify(t)).not.toMatch(/@|\b0\d{3,4} ?\d{3}/); // link their page; never an email or phone
    }
    expect(new Set(TEAMS.map((t) => t.slug)).size).toBe(TEAMS.length);
  });
});

describe('Oriam', () => {
  it('keeps classes only, with spaces, room and Book, and no Book when full', () => {
    const slots = normaliseOriam(oriamSessions);
    expect(slots.map((s) => s.title)).toEqual(['Walking Football', 'Les Mills Body Pump', 'Pickleball Drop-In']); // not the pitch hire
    expect(slots[0]).toMatchObject({ spaces: 0, capacity: 28, book: undefined, room: 'Academy Synthetic 1', provider: 'Oriam', cats: ['fitness-classes'] });
    expect(slots[0].start).toBe('2026-12-21T12:30:00.000Z');
    expect(slots[0].id).toBe('oriam-ORI1ASYN1230826-202612211230'); // stable, and fits the calendar route
    expect(slots[0].end).toBe('2026-12-21T13:30:00.000Z'); // their 13:29:59, to the minute
    expect(slots[1]).toMatchObject({ book: ORIAM_BOOK, venueId: venueBySlug('oriam')!.postId });
    expect(slots[1].spaces).toBeGreaterThan(0);
  });
  it('skips malformed rows and times', () => {
    const row = oriamSessions[1];
    const bad = (s: object) => ({ ...row, locations: [{ ...row.locations[0], slots: [{ ...row.locations[0].slots[0], ...s }] }] });
    expect(normaliseOriam([bad({ startTime: '2026-12-21T99:00:00Z' }), bad({ endTime: 'later' }), bad({ endTime: row.locations[0].slots[0].startTime }), null, { typeInd: 'class' }])).toEqual([]);
    expect(normaliseOriam({ not: 'a list' })).toEqual([]);
    expect(normaliseOriam([bad({ availability: {} })])[0]).toMatchObject({ spaces: null, ask: true }); // no figure: "Check with venue"
    const twoRooms = { ...row, locations: [row.locations[0], { ...row.locations[0], locationNameToDisplay: 'Studio 2' }] };
    expect(new Set(normaliseOriam([twoRooms]).map((s) => s.id)).size).toBe(2); // same class, same time, two rooms
    expect(normaliseOriam([{ ...row, id: 'CL1/../x?.y z' }])[0].id).toMatch(/^oriam-CL1xyz-\d{12}$/); // calendar route: [\w-] only
  });
  it('asks only for classes, not hire, parties, staff-only or students-only activities', () => {
    expect(new Set(oriamActivities.filter((a) => classIds(oriamActivities).includes(a.id)).map((a) => a.name)))
      .toEqual(new Set(['Walking Football', 'Les Mills Body Pump', 'Pickleball Drop-In']));
    expect(classIds(null)).toEqual([]);
    const many = Array.from({ length: 400 }, (_, i) => ({ id: `C${i}`, name: 'Yoga', description: '' }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(classIds(many)).toHaveLength(150); // the sessions URL stays short
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('gets the anonymous cookie, then the activity list and a week of classes with it: 3 fetches cold, none warm', async () => {
    const urls: string[] = [];
    let up = true;
    const fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      urls.push(url);
      if (!up) return new Response('down', { status: 503 });
      const h = init!.headers as Record<string, string>;
      expect(h['x-use-sso']).toBe('1');
      if (url.endsWith('/anonymous')) return new Response('', { headers: { 'set-cookie': 'Jwt=abc; path=/; secure; httponly' } });
      expect(h.cookie).toBe('Jwt=abc');
      return new Response(JSON.stringify(url.includes('/search/activities/') ? oriamActivities : oriamSessions));
    }) as unknown as typeof globalThis.fetch;
    let t = Date.parse('2026-12-20T10:00:00Z');
    const deps: Deps = { fetch, cache: memCache(), now: () => new Date(t), venueIds: [] };
    expect((await oriamSlots(deps)).slots).toHaveLength(3);
    expect(urls).toHaveLength(3);
    // from today, never the day before: Oriam answers 400 "DateFrom cannot be in the past" (#31 sent 23:00 the day before)
    expect(urls[2]).toContain('dateFrom=2026-12-20T00:00:00.000Z&dateTo=2026-12-27T23:59:59.999Z');
    expect(urls[2]).not.toContain('PIT5AS'); // pitch hire isn't asked for
    expect(await oriamSlots(deps)).toMatchObject({ stale: false });
    expect(urls).toHaveLength(3);
    t += 11 * 60_000; up = false;
    expect(await oriamSlots(deps)).toMatchObject({ stale: true, slots: { length: 3 } });
  });
  it('logs why a refresh failed, with the path but not the query, and nothing when it worked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const run = async (answer: (url: string) => Response) => {
      warn.mockClear();
      const fetch = vi.fn(async (u: RequestInfo | URL) => answer(String(u))) as unknown as typeof globalThis.fetch;
      await oriamSlots({ fetch, cache: memCache(), now: () => new Date('2026-12-20T10:00:00Z'), venueIds: [] });
      return warn.mock.calls.map((c) => String(c[0]));
    };
    const B = 'https://oriam.gladstonego.cloud';
    const cookie = { headers: { 'set-cookie': 'Jwt=abc' } };
    expect(await run(() => new Response('', { status: 403 }))).toEqual([`elfe: upstream failed: HTTP 403: ${B}/api/samlauthentication/anonymous`]);
    expect(await run(() => new Response(''))).toEqual([`elfe: upstream failed: no cookie: ${B}/api/samlauthentication/anonymous`]);
    expect(await run((u) => u.endsWith('/anonymous') ? new Response('', cookie) : new Response('<html>'))).toEqual([`elfe: upstream failed: not JSON: ${B}/api/search/activities/`]);
    expect(await run((u) => u.endsWith('/anonymous') ? new Response('', cookie)
      : u.includes('/search/') ? new Response(JSON.stringify(oriamActivities)) : new Response('', { status: 401 })))
      .toEqual([`elfe: upstream failed: HTTP 401: ${B}/api/availability/V2/sessions`]);
    expect(await run((u) => { throw new Error(`refused ${u.length}`); })).toEqual([expect.stringMatching(/^elfe: upstream failed: network error \(refused \d+\): /)]);
    expect(await run((u) => u.endsWith('/anonymous') ? new Response('', cookie)
      : new Response(JSON.stringify(u.includes('/search/') ? oriamActivities : oriamSessions)))).toEqual([]);
    warn.mockRestore();
  });
  it('asks from London\'s today in summer too, never yesterday', async () => {
    const urls: string[] = [];
    const fetch = vi.fn(async (u: RequestInfo | URL) => {
      urls.push(String(u));
      return String(u).endsWith('/anonymous') ? new Response('', { headers: { 'set-cookie': 'Jwt=abc' } })
        : new Response(JSON.stringify(String(u).includes('/search/') ? oriamActivities : []));
    }) as unknown as typeof globalThis.fetch;
    // 00:30 on 1 July in London is 23:30 UTC on 30 June
    await oriamSlots({ fetch, cache: memCache(), now: () => new Date('2027-06-30T23:30:00Z'), venueIds: [] });
    expect(urls[2]).toContain('dateFrom=2027-07-01T00:00:00.000Z&dateTo=2027-07-08T23:59:59.999Z');
  });
  it('takes a list with no classes as an empty week, not an outage', async () => {
    const fetch = vi.fn(async (u: RequestInfo | URL) => String(u).endsWith('/anonymous')
      ? new Response('', { headers: { 'set-cookie': 'Jwt=abc' } })
      : new Response(JSON.stringify(oriamActivities.filter((a) => a.name.includes('Pay & Play'))))) as unknown as typeof globalThis.fetch;
    const deps: Deps = { fetch, cache: memCache(), now: () => new Date('2026-12-20T10:00:00Z'), venueIds: [] };
    expect(await oriamSlots(deps)).toMatchObject({ slots: [], stale: false });
    expect(fetch).toHaveBeenCalledTimes(2); // no week asked for
  });
});

describe('AquaDash (Roller)', () => {
  it('turns their day into swim and kids sessions, with spaces and a Book link for that day, and no Book when full', () => {
    const slots = normaliseAquadash(aquadash);
    expect(slots).toHaveLength(5);
    expect(slots[0]).toMatchObject({ id: 'aquadash-202612270845', title: 'AquaDash', spaces: 0, book: undefined, start: '2026-12-27T08:45:00.000Z', end: '2026-12-27T09:35:00.000Z' });
    expect(slots[1]).toMatchObject({ spaces: 40, capacity: 50, cats: ['pool', 'kids-family'], book: `${AQUADASH_BOOK}?date=2026-12-27`, venueId: venueBySlug('royal-commonwealth-pool')!.postId });
  });
  it('reads London time in summer, gives no Book when sales are closed, and skips junk', () => {
    const day = (s: object) => normaliseAquadash([{ ...aquadash[0], sessions: [{ ...aquadash[0].sessions[1], ...s }] }]);
    expect(day({ date: '2027-07-04' })[0].start).toBe('2027-07-04T08:45:00.000Z');
    expect(day({ onlineSalesOpen: false })[0].book).toBeUndefined();
    expect(day({ capacityRemaining: null })[0]).toMatchObject({ spaces: null, ask: true });
    expect([...day({ date: '2026-02-31' }), ...day({ startTime: '25:00' }), ...day({ endTime: '09:00' })]).toEqual([]);
    expect(normaliseAquadash([null, { id: 'other', sessions: aquadash[0].sessions }])).toEqual([]);
  });
  it('asks once per day, and keeps the last good copy when Roller fails; an empty day is an answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let t = Date.parse('2026-12-26T10:00:00Z'), up = true;
    const fetch = vi.fn(async (u: RequestInfo | URL) => (up ? new Response(JSON.stringify(String(u).endsWith('2026-12-27') ? aquadash : [])) : new Response('', { status: 503 })));
    const deps: Deps = { fetch: fetch as unknown as typeof globalThis.fetch, cache: memCache(), now: () => new Date(t), venueIds: [] };
    const ask = () => AQUADASH.sessions(['2026-12-27', '2026-12-29'], deps, undefined);
    expect(await ask()).toMatchObject({ stale: false, slots: { length: 5 } });
    await ask();
    expect(fetch).toHaveBeenCalledTimes(2);
    t += 11 * 60_000; up = false;
    expect(await ask()).toMatchObject({ stale: true, slots: { length: 5 } });
    expect(warn.mock.calls[0][0]).toContain('HTTP 503');
    warn.mockRestore();
  });
  it('has a working calendar link, though its venue is Edinburgh Leisure\'s', async () => {
    const { default: worker } = await import('../src/worker');
    vi.stubGlobal('caches', { default: memCache() });
    const fetch = vi.fn(async () => new Response(JSON.stringify(aquadash)));
    vi.stubGlobal('fetch', fetch);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'));
    const s = normaliseAquadash(aquadash)[1];
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await worker.fetch(new Request(`https://elfe.cc/cal/2026-12-27/${s.venueId}/${s.id}.ics`), {} as never, ctx);
    vi.useRealTimers(); vi.unstubAllGlobals();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('SUMMARY:AquaDash');
    expect(fetch).toHaveBeenCalledOnce(); // Roller only, not Edinburgh Leisure
  });
  it('leaves other calendar links at Edinburgh Leisure venues to Edinburgh Leisure', async () => {
    const { default: worker } = await import('../src/worker');
    const urls: string[] = [];
    vi.stubGlobal('caches', { default: memCache() });
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => { urls.push(String(u)); return new Response('{"slots":[]}'); }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'));
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    // a number at AquaDash's venue; a non-number at a venue with no other provider
    for (const path of ['3272/6833283', '3277/abc-1']) await worker.fetch(new Request(`https://elfe.cc/cal/2026-12-27/${path}.ics`), {} as never, ctx);
    vi.useRealTimers(); vi.unstubAllGlobals();
    expect(urls.map((u) => u.replace(/.*\/timetable\//, ''))).toEqual(['date?post_id=3272&date=2026-12-27', 'date?post_id=3277&date=2026-12-27']);
  });
  it('when only Roller fails, says AquaDash is out of date, not the pool, and never that Edinburgh Leisure is down', async () => {
    const { default: worker } = await import('../src/worker');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('caches', { default: memCache() });
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => (String(u).includes('roller.app') ? new Response('', { status: 503 }) : new Response(JSON.stringify({ slots: [], table: Array.from({ length: 8 }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 26 + i)).toISOString().slice(0, 10), slots: [] })) })))));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'));
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const page = await (await worker.fetch(new Request('https://elfe.cc/venues/royal-commonwealth-pool'), {} as never, ctx)).text();
    vi.useRealTimers(); vi.unstubAllGlobals(); warn.mockRestore();
    expect(page).toContain("Couldn't reach AquaDash, so its times may be out of date.");
    expect(page).not.toContain("timetable isn't answering");
  });
});

describe('EICA Ratho climbing (Roller)', () => {
  const day = '2027-01-08', monday = '2027-01-11'; // a Friday
  const instructor = (raw: unknown) => eicaSlots(parseEica(raw)!, day).filter((s) => s.id.startsWith('eica-instructor'));
  it('lists courses as "Check with venue", with a Book link for that day', () => {
    const slots = eicaSlots(parseEica(eica)!, day).filter((s) => /^eica-\d/.test(s.id));
    expect(slots.map((s) => s.title)).toEqual(['Climbing Start Up', 'Climbing Start Up', 'Bouldering Start Up', 'Bouldering Start Up', 'Climbing RockTots']);
    expect(slots[0]).toMatchObject({ id: 'eica-911422-202701081000', tag: 'Adults only', spaces: null, ask: true, cal: true, cats: ['climbing'], start: '2027-01-08T10:00:00.000Z', end: '2027-01-08T12:00:00.000Z', book: `${EICA_BOOK}/911422?date=${day}` });
    expect(slots[4].cats).toContain('kids-family');
    expect(eicaSlots(parseEica(eica)!, '2027-01-09')).toEqual([]);
  });
  it('lists tasters, refreshers and coaching once per start time, naming only what is still free', () => {
    expect(instructor(eica).map((s) => s.start.slice(11, 16))).toEqual(['10:00', '12:00', '14:00', '16:00']);
    expect(instructor(eica)[0]).toMatchObject({ sub: 'Group taster, individual taster, personal coaching, refresher, family taster, bouldering taster', end: '', cats: ['climbing', 'kids-family'] });
    const left = (id: string, capacityRemaining: number | null) => ({ id, sessions: [{ date: day, startTime: '10:00', endTime: '11:00', capacityRemaining }] });
    expect(instructor([left('939533', 0), left('908520', 1), left('908514', null), left('908517', 1)])).toMatchObject([{ sub: 'Personal coaching, refresher', cats: ['climbing'] }]);
    expect(instructor([left('939533', 0), left('908520', -1)])).toEqual([]);
  });
  it("books Clip 'n Climb on its own page", () => {
    expect(eicaSlots([{ product: '908041', date: day, start: '10:00', end: '11:00' }], day)[0]).toMatchObject({ title: "Clip 'n Climb", book: `https://ecom.roller.app/eicaratho/activities/en/product/908041?date=${day}` });
  });
  it('skips junk sessions, and treats an answer without our products as a failure', () => {
    const one = (s: object) => parseEica([{ id: '911422', sessions: [{ date: day, startTime: '10:00', endTime: '12:00', ...s }] }]);
    expect(one({})).toHaveLength(1);
    expect([...one({ date: '2027-02-31' })!, ...one({ startTime: '25:00' })!, ...one({ endTime: '09:00' })!, ...one({ date: null })!]).toEqual([]);
    for (const raw of [null, {}, [], [null], [{ id: '905355', sessions: [] }]]) expect(parseEica(raw)).toBeNull();
  });
  it('adds the Monday social night, with no end time, and Quiet Climbing on Fridays', () => {
    expect(eicaSlots([], monday)).toMatchObject([{ title: 'Bouldering Social Night', start: '2027-01-11T19:00:00.000Z', end: '' }]);
    expect(eicaSlots([], day)).toMatchObject([{ title: 'Quiet Climbing', start: '2027-01-08T10:00:00.000Z', end: '2027-01-08T12:00:00.000Z' }]);
    expect(eicaSlots([], '2027-01-12')).toEqual([]);
  });
  it('lists nothing on a day the walls are shut, though Roller still offers courses', () => {
    const on = (date: string) => eicaSlots([{ product: '911422', date, start: '10:00', end: '12:00' }], date);
    expect(on('2027-01-01')).toEqual([]); // hours.ts; a Friday, so no Quiet Climbing either
    expect(on('2027-01-03')).toHaveLength(1);
  });
  it('asks both booking pages for 9 days, retries 3 times a run, then keeps the last good copy', async () => {
    const { db, rows } = fakeDb();
    let down = 0; // how many more answers fail
    const fetch = vi.fn(async () => (down-- > 0 ? new Response('', { status: 503 }) : Response.json(eica)));
    const deps: Deps = { fetch: fetch as unknown as typeof globalThis.fetch, cache: memCache(), now: () => new Date('2027-01-08T05:45:00Z'), venueIds: [], db };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await refreshDaily(deps, ['eica'])).toEqual({ eica: 'ok' });
    expect(fetch).toHaveBeenCalledTimes(18);
    down = 3;
    expect(await refreshDaily(deps, ['eica'])).toEqual({ eica: 'ok' });
    expect(fetch).toHaveBeenCalledTimes(18 + 21);
    const good = rows.eica.body;
    down = 4;
    expect(await refreshDaily(deps, ['eica'])).toEqual({ eica: 'failed' });
    expect(rows.eica.body).toBe(good);
    warn.mockRestore();
  });
});

describe('snowSlots', () => {
  it('costs a cookie GET and one POST cold, nothing but a cache read warm, and keeps the last good copy on failure', async () => {
    let calls = 0, up = true;
    const fetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      if (!up) return new Response('down', { status: 503 });
      if (!init?.method) return new Response('', { headers: { 'set-cookie': 'ASP.NET_SessionId=abc; path=/; HttpOnly' } });
      expect((init.headers as Record<string, string>).cookie).toBe('ASP.NET_SessionId=abc');
      return new Response(JSON.stringify(timetable));
    }) as unknown as typeof globalThis.fetch;
    let t = Date.parse('2026-12-20T10:00:00Z');
    const deps: Deps = { fetch, cache: memCache(), now: () => new Date(t), venueIds: [] };
    expect((await snowSlots(deps)).slots).toHaveLength(4);
    expect(calls).toBe(2);
    expect(await snowSlots(deps)).toMatchObject({ stale: false });
    expect(calls).toBe(2);
    t += 11 * 60_000; up = false;
    expect(await snowSlots(deps)).toMatchObject({ stale: true, slots: { length: 4 } });
  });
});

const CRONED = ['alien', 'craiglockhart', 'eica', 'hangar', 'snowCourses']; // the theatres', cinemas' and museums' are in stage.test.ts
it('runs every daily source from exactly one of the crons wrangler.jsonc schedules', () => {
  expect(Object.values(CRON_SOURCES).flat().sort()).toEqual([...CRONED, ...CRON_SOURCES['23 4 * * *']].sort());
  expect(CRON_SOURCES['23 4 * * *']).toHaveLength(15); // theatres, cinemas and museums
  // getBuiltinModule, not `import 'node:fs'`: tests are type-checked with Workers types only (as in scripts/eden.ts)
  const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string, e: string): string } } }).process.getBuiltinModule('node:fs');
  const crons = fs.readFileSync('wrangler.jsonc', 'utf8').match(/"crons":\s*\[([^\]]*)\]/)![1];
  expect(crons.match(/"[^"]+"/g)!.map((c: string) => c.slice(1, -1)).sort()).toEqual(Object.keys(CRON_SOURCES).sort());
});

describe('daily refresh and reads', () => {
  const now = new Date('2026-12-20T05:00:00Z');
  it('stores the Hangar week and the ski courses, and a failure keeps the last good copy', async () => {
    const { db, rows } = fakeDb();
    let coursesUp = true;
    const fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      if (url.includes('theclimbinghangar')) return new Response(HANGAR);
      if (url.includes('bookwhen')) return new Response(url.includes('/e/') ? EVENT : AGENDA);
      if (url.includes('roller.app')) return Response.json([...eica, ...craiglockhart]);
      if (!init?.method) return new Response('', { headers: { 'set-cookie': 'a=b' } });
      return coursesUp ? new Response(JSON.stringify(courses)) : new Response('', { status: 500 });
    }) as unknown as typeof globalThis.fetch;
    const deps: Deps = { fetch, cache: memCache(), now: () => now, venueIds: [], db };
    expect(await refreshDaily(deps, CRONED)).toEqual({ hangar: 'ok', snowCourses: 'ok', alien: 'ok', eica: 'ok', craiglockhart: 'ok' });
    expect(JSON.parse(rows.alien.body)).toEqual([]); // the agenda's events are all after the next 8 days
    expect(JSON.parse(rows.hangar.body)).toHaveLength(4);
    expect(JSON.parse(rows.snowCourses.body)).toHaveLength(3);
    coursesUp = false;
    expect(await refreshDaily(deps, CRONED)).toEqual({ hangar: 'ok', snowCourses: 'failed', alien: 'ok', eica: 'ok', craiglockhart: 'ok' });
    expect(JSON.parse(rows.snowCourses.body)).toHaveLength(3);
    expect((await otherLessons(deps)).filter((l) => l.sport === 'snowsports').map((l) => l.id)).toEqual([-19206, -18779, -18938]);
  });

  it('reads the event pages of Alien Rock events in the next 8 days, and keeps the last copy if one is unreadable', async () => {
    const { db, rows } = fakeDb();
    let eventPage = EVENT;
    const fetch = vi.fn(async (u: RequestInfo | URL) => new Response(String(u).includes('/e/') ? eventPage : AGENDA)) as unknown as typeof globalThis.fetch;
    const deps: Deps = { fetch, cache: memCache(), now: () => new Date('2027-01-25T05:00:00Z'), venueIds: [], db };
    expect(await refreshDaily(deps, ['alien'])).toEqual({ alien: 'ok' });
    expect(JSON.parse(rows.alien.body)).toEqual([
      { code: 'ev-sttl2-20270129163000', title: '#3 January comp', date: '2027-01-29', start: '16:30', end: '19:00', venue: 'alien-bloc', spaces: 96 },
      { code: 'ev-slevk-20270129193000', title: '#3 January & more', date: '2027-01-29', start: '19:30', end: '19:00', venue: 'alien-bloc', spaces: 96 },
    ]);
    expect(fetch).toHaveBeenCalledTimes(3); // the agenda, then each event
    eventPage = '<h1>changed layout</h1>';
    expect(await refreshDaily(deps, ['alien'])).toEqual({ alien: 'failed' });
    expect(JSON.parse(rows.alien.body)).toHaveLength(2);
  });

  it('serves the stored week as sessions, in one database read, and flags it after two days', async () => {
    const week = parseHangar(HANGAR);
    const { db, reads } = fakeDb({
      hangar: { fetched_at: '2026-12-20T05:00:00.000Z', body: JSON.stringify(week) },
      alien: { fetched_at: '2026-12-22T05:00:00.000Z', body: '[]' },
      eica: { fetched_at: '2026-12-22T05:00:00.000Z', body: '[]' },
      craiglockhart: { fetched_at: '2026-12-22T05:00:00.000Z', body: '[]' },
      ...Object.fromEntries(['capital', 'traverse', 'filmhouse', 'dominion', 'lyceum', 'churchHill', 'bedlam', 'scotsman', 'nms', 'nls', 'council', 'dynamicEarth', 'dovecot', 'fruitmarket', 'rsa'].map((r) => [r, { fetched_at: '2026-12-22T05:00:00.000Z', body: '[]' }])),
    });
    const fetch = vi.fn(async () => new Response('down', { status: 503 })) as unknown as typeof globalThis.fetch;
    const at = (iso: string): Deps => ({ fetch, cache: memCache(), now: () => new Date(iso), venueIds: [], db });
    const days = await providerDays(['2026-12-21', '2026-12-22'], at('2026-12-20T12:00:00Z'));
    expect(reads.n).toBe(1);
    expect(days.get('2026-12-21')!.slots.map((s) => s.title)).toContain('Squad'); // with Eden Rock's snapshot, which changes weekly
    // Boxing Day: Eden Rock and the Hangar are shut (hours.ts), so their weekly classes don't show
    const boxing = await providerDays(['2026-12-26'], at('2026-12-20T12:00:00Z'));
    expect(boxing.get('2026-12-26')!.slots.filter((s) => s.provider !== 'Midlothian Council')).toEqual([]);
    expect(edenSlots('2026-12-26').length).toBeGreaterThan(0); // they would without the closure (snapshot of Dec 2026)
    const snow = venueBySlug('midlothian-snowsports-centre')!.postId, hangar = venueBySlug('climbing-hangar-edinburgh')!.postId;
    const oriam = venueBySlug('oriam')!.postId;
    expect(days.get('2026-12-21')!.staleVenues).toEqual([snow, oriam]); // the slope and Oriam didn't answer
    expect(days.get('2026-12-21')!.staleProviders).toEqual(['AquaDash']); // nor Roller: the pool's own times are fine
    expect((await providerDays(['2026-12-23'], at('2026-12-22T06:00:00Z'))).get('2026-12-23')!.staleVenues).toEqual([snow, oriam, hangar]);
  });
});

describe('the cron, through the Worker', () => {
  it('posts to Slack only when a source failed, and never with no webhook set', async () => {
    const { default: worker } = await import('../src/worker');
    vi.stubGlobal('caches', { default: memCache() });
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      if (String(u).startsWith('https://hooks.slack.test/')) { posts.push(JSON.parse(String(init!.body)).text); return new Response('ok'); }
      return new Response('down', { status: 503 }); // every provider fails
    }));
    const run = async (env: Record<string, unknown>) => {
      const waits: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
      await worker.scheduled!({ cron: '0 5 * * *' } as ScheduledController, env as never, ctx);
      await Promise.all(waits);
    };
    await run({ DB: fakeDb().db });
    expect(posts).toEqual([]);
    await run({ DB: fakeDb().db, SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' });
    vi.unstubAllGlobals();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain('failed: hangar, alien');
  });

  it('reads near London through elfe-daily, and says so when that fails', async () => {
    const { default: worker } = await import('../src/worker');
    vi.stubGlobal('caches', { default: memCache() });
    const posts: string[] = [], asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      if (String(u).startsWith('https://hooks.slack.test/')) posts.push(JSON.parse(String(init!.body)).text); else asked.push(String(u));
      return new Response('down', { status: 503 });
    }));
    const run = async (DAILY: { fetch(u: string): Promise<Response> }) => {
      const waits: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
      await worker.scheduled!({ cron: '45 5 * * *' } as ScheduledController, { DB: fakeDb().db, DAILY, SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' } as never, ctx);
      await Promise.all(waits);
    };
    const { default: daily } = await import('../src/daily');
    const urls: string[] = [];
    await run({ fetch: async (u) => { urls.push(u); return Response.json({ body: [], blocked: [] }); } });
    expect(urls).toEqual(['https://elfe-daily/?row=eica&part=0']);
    expect([asked, posts]).toEqual([[], []]); // nothing fetched from here, nothing failed

    await run({ fetch: (u) => daily.fetch(new Request(u)) }); // the real one, with Roller down
    expect(posts.splice(0)).toEqual([expect.stringContaining('failed: eica (')]);
    expect(asked.splice(0).every((u) => u.startsWith('https://api.roller.app/'))).toBe(true);

    for (const broken of [async () => new Response('no', { status: 503 }), async () => { throw new Error('gone'); }, async () => Response.json({ body: null, blocked: ['api.roller.app'] })]) {
      await run({ fetch: broken });
      expect(asked).toEqual([]);
      expect(posts.splice(0)[0]).toContain('failed: eica (');
    }
    vi.unstubAllGlobals();
  });

  it('joins a row read in parts, and keeps the last copy if one is missing or all are empty', async () => {
    const { db, rows } = fakeDb();
    const deps: Deps = { fetch: vi.fn() as never, cache: memCache(), now: () => new Date('2027-01-02T04:23:00Z'), venueIds: [], db };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await refreshDaily(deps, ['filmhouse', 'rsa'], async (row, p) => (row === 'rsa' ? { events: [], exhibitions: [] } : [`film ${p}`]))).toEqual({ filmhouse: 'ok', rsa: 'ok' });
    expect(JSON.parse(rows.filmhouse.body)).toEqual(['film 0', 'film 1', 'film 2']);
    for (const read of [async (_: string, p: number) => (p === 1 ? null : ['x']), async () => []]) expect(await refreshDaily(deps, ['filmhouse'], read)).toEqual({ filmhouse: 'failed' });
    expect(JSON.parse(rows.filmhouse.body)).toHaveLength(3);
    warn.mockRestore();
  });

  it('places elfe-daily with elfe, and gives it no public address', () => {
    const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string, e: string): string } } }).process.getBuiltinModule('node:fs');
    const [site, daily] = ['wrangler.jsonc', 'wrangler.daily.jsonc'].map((f) => fs.readFileSync(f, 'utf8'));
    const pick = (s: string, re: RegExp) => s.match(re)![1];
    expect(pick(site, /"region": "([^"]+)"/)).toBe('aws:eu-west-2'); // both near London
    for (const re of [/"region": "([^"]+)"/, /"compatibility_date": "([^"]+)"/]) expect(pick(daily, re)).toBe(pick(site, re));
    expect(pick(site, /"service": "([^"]+)"/)).toBe(pick(daily, /"name": "([^"]+)"/));
    expect(daily).toMatch(/"workers_dev": false,\s+"preview_urls": false/);
    expect(daily).not.toContain('"routes"');
  });

  it('reports when each source was last stored at /_data/daily', async () => {
    const { default: worker } = await import('../src/worker');
    vi.stubGlobal('caches', { default: memCache() });
    const rows = { hangar: { fetched_at: '2026-12-20T05:00:00.000Z', body: '[]' } };
    const DB = { prepare: () => ({ all: async () => ({ results: Object.entries(rows).map(([name, r]) => ({ name, fetched_at: r.fetched_at })) }) }) };
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await worker.fetch(new Request('https://elfe.cc/_data/daily'), { DB } as never, ctx);
    expect(await res.json()).toEqual({ hangar: '2026-12-20T05:00:00.000Z', alien: null, eica: null, craiglockhart: null, snowCourses: null, capital: null, traverse: null, filmhouse: null, dominion: null, lyceum: null, churchHill: null, bedlam: null, scotsman: null, nms: null, nls: null, council: null, dynamicEarth: null, dovecot: null, fruitmarket: null, rsa: null }); // every row the cron or the GitHub job writes
    expect((await worker.fetch(new Request('https://elfe.cc/_data/daily'), {} as never, ctx)).status).toBe(503);
    vi.unstubAllGlobals();
  });
});

describe('the Climb page, end to end', () => {
  it('shows the Hangar sessions as "Check with venue" cards, under the open row, with no calendar button', async () => {
    const { default: worker } = await import('../src/worker');
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', { default: { match: async (k: string) => store.get(String(k))?.clone(), put: async (k: string, r: Response) => { store.set(String(k), r.clone()); } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ slots: [] }))));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T09:00:00Z')); // Monday morning
    const { db } = fakeDb({ hangar: { fetched_at: '2026-12-21T05:00:00.000Z', body: JSON.stringify(parseHangar(HANGAR)) } });
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const page = await (await worker.fetch(new Request('https://elfe.cc/today/climb'), { DB: db } as never, ctx)).text();
    vi.unstubAllGlobals();
    expect(page).toMatch(/Turn up while open[\s\S]*<li class="card"[^>]*data-provider="The Climbing Hangar"/);
    expect(page).toContain('Check with venue');
    expect(page).toMatch(/Squad[\s\S]*btn-cal--none/);
    expect(page).not.toContain('<span class="card__provider">'); // "The Climbing Hangar Edinburgh" already says who runs it
  });
});

describe('provider registry', () => {
  it('gives every other-provider venue exactly one registered provider, and only real venues', () => {
    const other = venues.filter((v) => v.provider).map((v) => v.slug).sort();
    const claimed = PROVIDERS.flatMap((p) => p.venues).filter((s) => !['royal-commonwealth-pool', 'edinburgh-international-climbing-arena', 'craiglockhart-leisure-tennis-centre'].includes(s)); // Edinburgh Leisure's: AquaDash, ASN Soft Play, EICA Ratho climbing and the golf simulator add to them
    expect([...claimed].sort()).toEqual(other); // each once, none missing, none made up
  });

  it('names every provider on the Data sources page', () => {
    const page = String(sourcesPage());
    for (const p of PROVIDERS) expect(page, p.name).toContain(p.name);
  });

  it('keeps each provider within its declared cost on its longest path, cold', async () => {
    for (const p of PROVIDERS) {
      let n = 0;
      const store = new Map<string, Response>();
      const cache = { match: async (k: string) => { n++; return store.get(k)?.clone(); }, put: async (k: string, r: Response) => { n++; store.set(k, r.clone()); } } as unknown as Cache;
      // every answer works and sets a cookie, so each live provider takes every step (cookie, list, data)
      const fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
        n++;
        const url = String(u);
        const body = url.includes('legendonline') ? (init?.method ? timetable : '') : url.includes('/search/activities/') ? oriamActivities : url.includes('/availability/') ? oriamSessions : url.includes('roller.app') ? aquadash : '';
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { 'set-cookie': 'S=1; path=/' } });
      }) as unknown as typeof globalThis.fetch;
      const deps: Deps = { fetch, cache, now: () => new Date('2026-12-20T10:00:00Z'), venueIds: [] };
      const r = await p.sessions(['2026-12-21'], deps, undefined);
      expect(r.stale, p.name).toBe(false);
      expect(n, p.name).toBeLessThanOrEqual(p.cost + (p.dayCost ?? 0)); // one day asked for
    }
    expect(providersCost(PROVIDERS)).toBe(12); // 5 + 6 + one daily read: what a page with every provider leaves room for
  });

  it('keeps each daily refresh within its declared cost, and each cron run within the free plan', async () => {
    for (const [row, cost] of Object.entries(dailyCosts())) expect(cost, row).toBeLessThanOrEqual(50);
    // elfe's side, if one cron ran every row: a call each (Filmhouse three), a write each, and Slack. At most 32 Workers per run
    const calls = Object.keys(dailyCosts()).length + 2;
    expect(calls).toBeLessThan(32);
    expect(calls + Object.keys(dailyCosts()).length + 1).toBeLessThanOrEqual(50);
    const writes = { n: 0 };
    const { db } = fakeDb();
    const counted = { prepare: (sql: string) => { const s = db.prepare(sql); return { bind: (...a: unknown[]) => { const b = s.bind(...a); return { all: b.all, run: async () => { writes.n++; return b.run(); } }; } }; } } as unknown as D1Database;
    for (const p of PROVIDERS) {
      if (!p.daily || !CRONED.includes(p.daily.row)) continue; // the theatres', cinemas' and museums' cap their own pages (stage.test.ts)
      let n = 0;
      writes.n = 0;
      const fetch = vi.fn(async (u: RequestInfo | URL) => { n++; const url = String(u); return new Response(url.includes('roller.app') ? JSON.stringify([...eica, ...craiglockhart]) : url.includes('theclimbinghangar') ? HANGAR : url.includes('/e/') ? EVENT : AGENDA); }) as unknown as typeof globalThis.fetch;
      const deps: Deps = { fetch, cache: memCache(), now: () => new Date('2027-01-25T05:00:00Z'), venueIds: [], db: counted };
      expect(await refreshDaily(deps, [p.daily.row]), p.name).toEqual({ [p.daily.row]: 'ok' });
      expect(n + writes.n, p.name).toBeLessThanOrEqual(p.daily.cost);
    }
  });

  it('answers a calendar link from the session\'s own provider only', async () => {
    const { default: worker } = await import('../src/worker');
    const store = new Map<string, Response>();
    let n = 0;
    vi.stubGlobal('caches', { default: { match: async (k: string) => { n++; return store.get(String(k))?.clone(); }, put: async (k: string, r: Response) => { n++; store.set(String(k), r.clone()); } } });
    vi.stubGlobal('fetch', vi.fn(async () => { n++; return new Response('down', { status: 503 }); }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
    const date = '2026-12-21';
    const s = edenSlots(date)[0];
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await worker.fetch(new Request(`https://elfe.cc/cal/${date}/${s.venueId}/${s.id}.ics`), {} as never, ctx);
    vi.useRealTimers(); vi.unstubAllGlobals();
    expect(res.status).toBe(404); // Eden Rock's classes are "Check with venue": no calendar button
    expect(n).toBe(0); // and finding that out asked nobody: not the ski slope, not Oriam
  });
});
