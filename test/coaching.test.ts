import { describe, expect, it } from 'vitest';
import raw from './fixtures/coaching.json';
import { aboutUrl, BOOK_URL, COACHING, normaliseLessons, sportOf } from '../src/coaching';

const data = normaliseLessons(raw as Record<string, unknown>, '2026-12-17T09:00:00.000Z');
const byId = (id: number) => data.lessons.find((l) => l.id === id)!;

describe('normaliseLessons', () => {
  it('keeps every well-formed class from the sample', () => {
    expect(data.lessons).toHaveLength((raw as { classes: unknown[] }).classes.length);
    expect(data.fetchedAt).toBe('2026-12-17T09:00:00.000Z');
  });

  it('reads day 0 as Sunday and times as minutes after midnight', () => {
    const l = byId(7207); // Swim Skills 1+, Drumbrae, Tuesday 15:30–15:55 (checked against their next-session date)
    expect(l).toMatchObject({ name: 'Swim Skills 1+', sport: 'swimming', age: 'junior', day: 2, start: '15:30', end: '15:55', venue: 'Drumbrae Leisure Centre', venueSlug: 'drumbrae-leisure-centre', spaces: 3 });
  });

  it('sorts Monday first, Sunday last, then by time', () => {
    const days = data.lessons.map((l) => (l.day + 6) % 7);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(data.lessons.at(-1)!.day).toBe(0);
  });

  it('keeps full, over-full and unknown-size classes, with spaces null when size is unknown', () => {
    expect(data.lessons.some((l) => l.spaces !== null && l.spaces < 0)).toBe(true);
    const unknown = data.lessons.filter((l) => l.spaces === null);
    expect(unknown.length).toBeGreaterThan(0);
  });

  it('never keeps teacher data', () => {
    const json = JSON.stringify(normaliseLessons({ ...(raw as object), teachers: { 9: 'Jane D' }, classes: [{ ...(raw as { classes: object[] }).classes[0], t: 9 }] }, 'x'));
    expect(json).not.toMatch(/Jane|teacher|"t":/);
  });

  it('tags age groups and ASN classes from their level paths', () => {
    const ages = new Set(data.lessons.map((l) => l.age));
    expect(ages).toEqual(new Set(['under5', 'junior', 'adult']));
    expect(data.lessons.some((l) => l.asn)).toBe(true);
    expect(data.lessons.filter((l) => /Baby|Toddler|Nippers/.test(l.name)).every((l) => l.age === 'under5')).toBe(true);
    expect(data.lessons.filter((l) => /Swim Adult/.test(l.name)).every((l) => l.age === 'adult')).toBe(true);
  });

  it('links centres that are elfe venues, and leaves the rest unlinked', () => {
    expect(data.lessons.filter((l) => l.venue === 'Meadows Tennis').every((l) => l.venueSlug === null)).toBe(true);
  });

  it('skips malformed classes instead of failing', () => {
    const bad = normaliseLessons({ centres: { 1: 'X' }, courseGroups: { 1: 'Swimming' }, classes: [{ id: 'a' }, { id: 1, name: 'Ok', ce: 1, cg: 1, d: 9, s: 600, e: 630 }, null, { id: 2, name: 'Ok', ce: 1, cg: 1, d: 1, s: 600, e: 630, sz: 8, av: 2 }, { id: 3, name: 'Ok', ce: 1, cg: 1, d: 1, s: 90.5, e: 120 }, { id: 4, name: 'Ok', ce: 1, cg: 1, d: 1, s: 600, e: 600 }] }, 'x'); // fractional and zero-length times are skipped
    expect(bad.lessons.map((l) => l.id)).toEqual([2]);
    expect(normaliseLessons({}, 'x').lessons).toEqual([]);
  });
});

describe('links', () => {
  it('Book goes to their portal login, the same place as their own button', () => {
    expect(BOOK_URL).toBe('https://edinburghleisure.courseprogress.co.uk/login');
  });

  it('About goes to the sport page, adult swimming to the adult page, unknown sports to the overview', () => {
    expect(aboutUrl(byId(7207))).toBe(`${COACHING}swimming-for-children/`);
    const adult = data.lessons.find((l) => l.sport === 'swimming' && l.age === 'adult')!;
    expect(aboutUrl(adult)).toBe(`${COACHING}adult-swim-classes/`);
    expect(sportOf('Curling')).toMatchObject({ slug: 'curling', about: COACHING });
  });
});
