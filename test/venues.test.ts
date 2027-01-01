import { it, expect } from 'vitest';
import { BUS, byArea, venues, venueById, venueBySlug } from '../src/venues';

it('has the 17 timetable venues, the 6 golf courses and the hand-kept venues', () => {
  expect(venues.filter((v) => !v.golf && !v.provider).length).toBe(17);
  expect(venues.filter((v) => v.provider).map((v) => v.slug)).toEqual(['climbing-hangar-edinburgh', 'alien-rock', 'alien-bloc', 'eden-rock-edinburgh', 'midlothian-snowsports-centre', 'oriam', 'world-of-football-corn-exchange', 'tynecastle-park', 'goldenacre', 'festival-theatre', 'kings-theatre', 'studio-theatre', 'traverse-theatre', 'filmhouse', 'dominion-cinema', 'royal-lyceum-theatre', 'church-hill-theatre', 'bedlam-theatre', 'scotsman-picturehouse', 'tumbles-at-portobello', 'national-museum-of-scotland', 'national-war-museum', 'national-museums-collection-centre', 'national-library-of-scotland', 'city-art-centre', 'museum-of-edinburgh', 'lauriston-castle', 'dynamic-earth', 'dovecot-studios', 'fruitmarket', 'royal-scottish-academy']);
  expect(new Set(venues.map((v) => v.postId)).size).toBe(venues.length);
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

it('two days of every Edinburgh Leisure venue, golf included, stays within the free plan 50-call limit', () => {
  expect(venues.filter((v) => !v.provider).length * 2).toBeLessThanOrEqual(48);
});

it('puts every venue in an area, so none falls into Other', () => {
  const groups = byArea(venues, (v) => v.slug);
  expect(groups.map(([a]) => a)).toEqual(['Leith & North', 'Portobello & East', 'City Centre', 'South', 'West & South West', 'Outskirts']);
  expect(groups.flatMap(([, vs]) => vs)).toHaveLength(venues.length);
  expect(byArea([{ s: 'somewhere-new' }], (x) => x.s)).toEqual([['Other', [{ s: 'somewhere-new' }]]]);
});

it('only lists bus routes for real venues, as route numbers or Tram', () => {
  for (const [slug, routes] of Object.entries(BUS)) {
    expect(venueBySlug(slug), slug).toBeDefined();
    expect(routes.length).toBeGreaterThan(0);
    for (const r of routes) expect(r).toMatch(/^(\d+[A-Z]?|Tram)$/);
  }
});
