import { it, expect } from 'vitest';
import { venues, venueById, venueBySlug } from '../src/venues';

it('has the 17 timetable venues and the 6 golf courses', () => {
  expect(venues.filter((v) => !v.golf).length).toBe(17);
  expect(venues.filter((v) => v.golf).map((v) => v.slug).sort()).toEqual([
    'braid-hills-golf-course', 'carrick-knowe-golf-course', 'craigentinny-golf-course',
    'portobello-golf-course', 'silverknowes-golf-course', 'wee-braids-golf-course',
  ]);
});

it('looks up the Royal Commonwealth Pool by slug and id', () => {
  const v = venueBySlug('royal-commonwealth-pool')!;
  expect(v.postId).toBe(3272);
  expect(v.code).toBe('RCP');
  expect(v.lat).toBeCloseTo(55.939, 3);
  expect(v.lng).toBeCloseTo(-3.173, 3);
  expect(venueById(3272)).toBe(v);
  expect(venueBySlug('nope')).toBeUndefined();
});

it('every venue has finite coordinates', () => {
  for (const v of venues) {
    expect(Number.isFinite(v.lat) && Number.isFinite(v.lng)).toBe(true);
  }
});

it('two days of every venue, golf included, stays within the free plan 50-call limit', () => {
  expect(venues.length * 2).toBeLessThanOrEqual(48);
});
