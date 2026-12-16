import { it, expect, describe } from 'vitest';
import { parseState, toQuery, matches, compareBy, PRESETS } from '../public/core.js';

const card = (o: Record<string, string> = {}) => ({
  start: '2026-12-21T13:00:00.000Z', mins: '780', cats: 'pool kids-family', venue: '3272',
  title: 'Junior swim', venueName: 'Royal Commonwealth Pool', room: 'Teaching Pool', spaces: '4', ...o,
});

describe('parseState / toQuery', () => {
  it('reads your example from the URL', () => {
    const s = parseState('?days=mon,wed,fri&what=swim&who=kids&from=12');
    expect(s).toMatchObject({ days: ['mon', 'wed', 'fri'], what: ['swim'], who: 'kids', from: 12, to: null, v: [], sort: 'time', dir: 'asc', q: '' });
  });
  it('accepts repeated params from a plain form submit', () => {
    expect(parseState('?days=mon&days=fri&v=3272&v=3253').days).toEqual(['mon', 'fri']);
    expect(parseState('?v=3272&v=3253').v).toEqual(['3272', '3253']);
  });
  it('ignores junk', () => {
    expect(parseState('?from=abc&to=99&who=aliens&sort=nope&dir=up')).toMatchObject({ from: null, to: null, who: 'everyone', sort: 'time', dir: 'asc' });
  });
  it('writes a short, readable query and round-trips', () => {
    const s = parseState('?days=mon,wed,fri&what=swim&who=kids&from=12');
    expect(toQuery(s)).toBe('days=mon,wed,fri&what=swim&who=kids&from=12');
    expect(toQuery(parseState(''))).toBe('');
    expect(toQuery({ ...parseState(''), sort: 'venue', dir: 'desc', q: 'leith' })).toBe('sort=venue&dir=desc&q=leith');
  });
});

describe('matches', () => {
  const s = (q: string) => parseState(q);
  it('your example: kids swimming after 12:00', () => {
    expect(matches(card(), s('?what=swim&who=kids&from=12'))).toBe(true);
    expect(matches(card({ mins: '690' }), s('?what=swim&who=kids&from=12'))).toBe(false); // 11:30
    expect(matches(card({ cats: 'pool' }), s('?what=swim&who=kids'))).toBe(false);      // not for kids
    expect(matches(card({ cats: 'fitness-classes kids-family' }), s('?what=swim&who=kids'))).toBe(false);
  });
  it('what is any-of', () => {
    expect(matches(card({ cats: 'gym-cardio' }), s('?what=swim,gym'))).toBe(true);
  });
  it('until is exclusive', () => {
    expect(matches(card({ mins: '1020' }), s('?to=17'))).toBe(false); // 17:00
    expect(matches(card({ mins: '1019' }), s('?to=17'))).toBe(true);
  });
  it('venues are any-of', () => {
    expect(matches(card(), s('?v=3253,3272'))).toBe(true);
    expect(matches(card(), s('?v=3253'))).toBe(false);
  });
  it('text filter looks at activity, venue and room, any case', () => {
    expect(matches(card(), s('?q=ROYAL'))).toBe(true);
    expect(matches(card(), s('?q=teaching'))).toBe(true);
    expect(matches(card(), s('?q=leith'))).toBe(false);
  });
  it('no filters matches everything', () => {
    expect(matches(card(), s(''))).toBe(true);
  });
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

it('time presets', () => {
  expect(PRESETS).toEqual({ morning: { from: null, to: 12 }, afternoon: { from: 12, to: 17 }, evening: { from: 17, to: null } });
});
