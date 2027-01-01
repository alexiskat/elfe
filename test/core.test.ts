import { it, expect, describe } from 'vitest';
import { readSort, sortQuery, matchesText, compareBy, nearest, findNames, savedQuery, cutOff, railPill } from '../public/core.js';
import { venues } from '../src/venues';
import { parseView } from '../src/view';

const card = (o: Record<string, string> = {}) => ({
  start: '2026-12-21T13:00:00.000Z', title: 'Junior swim', venueName: 'Royal Commonwealth Pool', room: 'Teaching Pool', spaces: '4', ...o,
});

describe('readSort / sortQuery', () => {
  it('reads sort, direction and text from the URL, ignoring junk', () => {
    expect(readSort('?days=mon&sort=venue&dir=desc&q=leith')).toEqual({ sort: 'venue', dir: 'desc', q: 'leith' });
    expect(readSort('?sort=nope&dir=up')).toEqual({ sort: 'time', dir: 'asc', q: '' });
  });
  it('writes only what differs from the default', () => {
    expect(sortQuery({ sort: 'time', dir: 'asc', q: '' })).toBe('');
    expect(sortQuery({ sort: 'venue', dir: 'desc', q: 'leith walk' })).toBe('sort=venue&dir=desc&q=leith%20walk');
  });
});

it('text filter looks at activity, venue and room, any case', () => {
  expect(matchesText(card(), '')).toBe(true);
  expect(matchesText(card(), 'ROYAL')).toBe(true);
  expect(matchesText(card(), 'teaching')).toBe(true);
  expect(matchesText(card(), 'leith')).toBe(false);
});

it('text filter matches the tag too', () => {
  expect(matchesText(card({ tag: 'Women only' }), 'women')).toBe(true);
  expect(matchesText(card(), 'women')).toBe(false);
});

it('text filter matches the class under an umbrella title', () => {
  expect(matchesText(card({ title: 'Social Sports', sub: 'Pickleball' }), 'pickle')).toBe(true);
  expect(matchesText(card({ title: 'Social Sports' }), 'pickle')).toBe(false);
});

it('text filter ignores dots and punctuation', () => {
  const rpm = card({ title: 'Cycling', sub: 'R.P.M.' });
  expect(matchesText(rpm, 'rpm')).toBe(true);
  expect(matchesText(rpm, 'R.P.M')).toBe(true);
  expect(matchesText(card({ title: 'Keep Active', sub: 'Strength & Bal' }), 'strength bal')).toBe(true);
  expect(matchesText(card({ title: "Tums, Bums and Thighs" }), 'tums bums')).toBe(true);
  expect(matchesText(card({ title: 'Get Up + Go' }), 'get up go')).toBe(true);
  expect(matchesText(rpm, 'rpx')).toBe(false);
});

it('text filter of only punctuation or spaces shows everything', () => {
  expect(matchesText(card(), '.')).toBe(true);
  expect(matchesText(card(), '  ')).toBe(true);
});

describe('compareBy', () => {
  const a = card({ start: '2026-12-21T10:00:00.000Z', title: 'Bravo', venueName: 'Zeta', room: 'B', spaces: '2' });
  const b = card({ start: '2026-12-21T09:00:00.000Z', title: 'Alpha', venueName: 'Alpha', room: 'A', spaces: '9' });
  const d = card({ start: '2026-12-21T08:00:00.000Z', title: 'Drop', venueName: 'M', room: 'C', spaces: '-1' });
  const order = (key: string, dir: string) => [a, b, d].sort(compareBy(key, dir)).map((c) => c.title);
  it('sorts by time, text columns and spaces, both ways', () => {
    expect(order('time', 'asc')).toEqual(['Drop', 'Alpha', 'Bravo']);
    expect(order('title', 'desc')).toEqual(['Drop', 'Bravo', 'Alpha']);
    expect(order('venue', 'asc')).toEqual(['Alpha', 'Drop', 'Bravo']);
    expect(order('spaces', 'desc')).toEqual(['Drop', 'Alpha', 'Bravo']); // drop in = unlimited
    expect(order('spaces', 'asc')).toEqual(['Bravo', 'Alpha', 'Drop']);
  });
});

describe('findNames (Find a venue)', () => {
  const names = venues.map((v) => v.name);
  const find = (q: string) => { const r = findNames(names, q); return { close: r.close, found: names.filter((_, i) => r.shown[i]) }; };
  it('finds names by any part, in any order, without punctuation', () => {
    expect(find('pool common')).toEqual({ close: false, found: ['Royal Commonwealth Pool'] });
    expect(find('kings')).toEqual({ close: false, found: ["King's Theatre"] });
    expect(find('eica')).toEqual({ close: false, found: ['E.I.C.A. Ratho'] });
    expect(find('golf').found).toHaveLength(6);
    expect(find('  ').found).toHaveLength(names.length);
  });
  it('forgives typos, even half-way through a word', () => {
    for (const [typed, name] of [['comonwelth', 'Royal Commonwealth Pool'], ['glenogel', 'Glenogle Swim Centre'], ['portobelo swim', 'Portobello Swim Centre'], ['flimhouse', 'Filmhouse'], ['travrse', 'Traverse Theatre'], ['warendr', 'Warrender Swim Centre'], ['domnion', 'Dominion Cinema']])
      expect(find(typed), typed).toEqual({ close: true, found: [name] });
  });
  it('never guesses when a name is spelled that way, or from a few letters', () => {
    expect(find('leith')).toEqual({ close: false, found: ['Leith Victoria Swim Centre'] });
    expect(find('xqz')).toEqual({ close: false, found: [] });
    expect(find('bowling alley')).toEqual({ close: false, found: [] });
  });
});

describe('nearest (Near me)', () => {
  const rows = [{ d: 0.3, only: 'film' }, { d: 0.5, only: 'golf' }, { d: 1.2 }, { d: 3, only: 'theatre' }];
  it('skips golf courses, theatres and cinemas unless theirs is ticked', () => {
    expect(nearest(rows, ['swim'])).toBe(rows[2]);
    expect(nearest(rows, [])).toBe(rows[2]); // All leaves them out
    expect(nearest(rows, ['golf', 'swim'])).toBe(rows[1]);
  });
  it('skips the pools when only theatre is ticked', () => {
    expect(nearest(rows, ['theatre'])).toBe(rows[3]);
  });
  it('finds a museum for either of its activities', () => {
    const museum = { d: 2, only: 'event,exhibition' };
    expect(nearest([{ d: 1 }, museum], ['exhibition'])).toBe(museum);
    expect(nearest([museum, { d: 3 }], ['swim'])).toEqual({ d: 3 });
  });
  it('falls back to the closest when nothing else fits', () => {
    expect(nearest([{ d: 2, only: 'golf' }], ['swim'])).toEqual({ d: 2, only: 'golf' });
  });
});

describe('savedQuery (Save filters)', () => {
  const now = new Date('2026-12-16T09:00:00Z');
  const form = (...e: [string, string][]): [string, string][] => [['days', ''], ['what', ''], ...e];
  it('keeps activity, kids, time, venues and the text filter, never the days', () => {
    const q = savedQuery(form(['days', 'thu'], ['what', 'swim'], ['what', 'gym'], ['who', 'kids'], ['from', '17'], ['to', ''], ['venue', 'leith-victoria-swim-centre']), 'aqua');
    expect(q).not.toMatch(/days/);
    const v = parseView('/', new URLSearchParams(q), now)!;
    expect(v.what).toEqual(['swim', 'gym']);
    expect(v.kids).toBe(true);
    expect([v.from, v.to]).toEqual([17, null]);
    expect(v.venues.map((x) => x.slug)).toEqual(['leith-victoria-swim-centre']);
    expect(v.days).toEqual(['2026-12-16']); // the date always starts at today
    expect(new URLSearchParams(q).get('q')).toBe('aqua');
  });
  it('nothing ticked means every activity, not the Swim default', () => {
    expect(parseView('/', new URLSearchParams(savedQuery(form(), '')), now)!.what).toEqual([]);
  });
  it('lessons: sports always, then levels, time, venues and Has spaces; never the days', () => {
    const entries: [string, string][] = [['sport', 'swimming'], ['sport', 'tennis'], ['days', 'thu'], ['age', 'junior'], ['level', 'swim-skills-1'], ['from', ''], ['to', '12'], ['venue', 'meadows-tennis'], ['spaces', '1']];
    expect(savedQuery(entries, 'leith', 'sport')).toBe('sport=swimming,tennis&age=junior&level=swim-skills-1&to=12&venue=meadows-tennis&spaces=1&q=leith');
  });
  it('is the same string for the same filters, so the page can tell saved from changed', () => {
    expect(savedQuery(form(['what', 'gym'], ['from', '']), '')).toBe(savedQuery(form(['what', 'gym']), ''));
  });
});

describe('cutOff (the sports rail\'s "+N more")', () => {
  const box = { left: 0, right: 300 };
  const chip = (left: number, width = 90) => ({ left, right: left + width });
  it('counts chips past either edge, and one under the right-edge fade', () => {
    expect(cutOff(box, [chip(0), chip(100), chip(200)])).toBe(0); // ends at 290, clear of the fade
    expect(cutOff(box, [chip(0), chip(100), chip(205), chip(305)])).toBe(2); // 295 is under the fade
    expect(cutOff(box, [chip(-50), chip(50), chip(150)])).toBe(1); // scrolled: one off the left
  });
  it('is 0 with no chips', () => expect(cutOff(box, [])).toBe(0));
  it('scrolled to the end (no fade): the last chip, inside the padding, is not cut off', () => {
    expect(cutOff(box, [chip(-100), chip(5), chip(105), chip(205)], 0)).toBe(1); // 295 < 300; only the one off the left
  });
});

describe('railPill', () => {
  it('shows the count while closed, hides when nothing is cut off, says Show less while open', () => {
    expect(railPill(false, 4)).toEqual({ hidden: false, expanded: 'false', label: '+4 more' });
    expect(railPill(false, 0)).toEqual({ hidden: true, expanded: 'false', label: '+0 more' });
    expect(railPill(true, 0)).toEqual({ hidden: false, expanded: 'true', label: 'Show less' });
  });
});
