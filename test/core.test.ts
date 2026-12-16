import { it, expect, describe } from 'vitest';
import { readSort, sortQuery, matchesText, compareBy, nearest } from '../public/core.js';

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

describe('nearest (Near me)', () => {
  const rows = [{ d: 0.5, golf: true }, { d: 1.2, golf: false }, { d: 3, golf: false }];
  it('skips golf courses unless golf is wanted', () => {
    expect(nearest(rows, false)).toBe(rows[1]);
    expect(nearest(rows, true)).toBe(rows[0]);
  });
  it('falls back to the closest when nothing else fits', () => {
    expect(nearest([{ d: 2, golf: true }], false)).toEqual({ d: 2, golf: true });
  });
});
