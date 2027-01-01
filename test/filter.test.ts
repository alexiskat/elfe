import { it, expect } from 'vitest';
import { selectSlots } from '../src/filter';
import { isChip, CHIP_CATS } from '../src/activities';
import type { Slot } from '../src/types';

const slot = (id: string, start: string, cats: string[], title = id): Slot => ({
  id, title, group: '', venueId: 1, venueName: '', room: '', start, end: start,
  spaces: 1, capacity: 1, cats, details: '',
});
const now = new Date('2026-12-16T10:00:00Z');

it('drops sessions that already started', () => {
  const out = selectSlots([slot('a', '2026-12-16T09:00:00.000Z', ['pool']), slot('b', '2026-12-16T11:00:00.000Z', ['pool'])], { now });
  expect(out.map((s) => s.id)).toEqual(['b']);
});
it('filters by chip', () => {
  const out = selectSlots([slot('a', '2026-12-16T11:00:00.000Z', ['pool']), slot('b', '2026-12-16T11:00:00.000Z', ['gym-cardio'])], { now, chip: 'swim' });
  expect(out.map((s) => s.id)).toEqual(['a']);
});
it('sorts by start then title', () => {
  const out = selectSlots([
    slot('c', '2026-12-16T12:00:00.000Z', [], 'A'),
    slot('b', '2026-12-16T11:00:00.000Z', [], 'Z'),
    slot('a', '2026-12-16T11:00:00.000Z', [], 'M'),
  ], { now });
  expect(out.map((s) => s.id)).toEqual(['a', 'b', 'c']);
});
it('knows the chips', () => {
  expect(CHIP_CATS).toEqual({ swim: 'pool', fitness: 'fitness-classes', gym: 'gym-cardio', team: 'team-sports', climb: 'climbing', snow: 'snowsports', golf: 'golf', theatre: 'theatre', film: 'film', event: 'events', exhibition: 'exhibitions', kids: 'kids-family' });
  expect(isChip('golf')).toBe(true);
  expect(isChip('tennis')).toBe(false);
});
