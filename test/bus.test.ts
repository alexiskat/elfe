import { it, expect } from 'vitest';
import { counts, routeChanges, routesNear, sortRoutes } from '../scripts/bus.ts';
import { BUS, venueBySlug } from '../src/venues';
import stops from './fixtures/bustimes-rcp.json'; // bustimes.org stop map around the Commonwealth Pool, 17 Dec 2026

// Lothian Buses + Lothian Country line names on bustimes.org that day (night, X and H ones included, as the API sends them)
const LINES = new Set(['1', '2', '3', '4', '5', '7', '8', '9', '10', '11', '12', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24',
  '25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38', '39', '44', '45', '47', '48', '49', '100', '22A', '37A',
  '39A', '47B', 'N3', 'N30', 'N31', 'N37', 'X33', 'X62', 'H3', 'H30', 'H31', 'H37', '43', '70', '71', 'X18']);

it('finds the Commonwealth Pool\'s routes in a real stop map, as src/bus.json has them', () => {
  const rcp = venueBySlug('royal-commonwealth-pool')!;
  expect(routesNear(stops, rcp, 450, LINES, new Set(['T50']))).toEqual(BUS['royal-commonwealth-pool']);
});

it('skips night, express, Hogmanay and Airlink routes, other operators and stops out of range', () => {
  expect(['N3', 'X33', 'H31', '100', '7', '47B'].filter(counts)).toEqual(['7', '47B']);
  const at = { lat: 55.95, lng: -3.19 };
  const near = { lat: 55.951, lng: -3.19, services: ['26', '51', 'T50'] }; // ~110 m: 51 is Borders Buses, T50 the tram
  const far = { lat: 55.96, lng: -3.19, services: ['44'] }; // ~1.1 km
  expect(routesNear([near, far], at, 450, LINES, new Set(['T50']))).toEqual(['26', 'Tram']);
});

it('sorts routes numerically with the tram last', () => {
  expect(sortRoutes(['Tram', '47B', '22A', '7', '22', '100'])).toEqual(['7', '22', '22A', '47B', '100', 'Tram']);
});

it('reports what a venue gained and lost, or nothing when it is the same', () => {
  expect(routeChanges('Dalry Swim Centre', ['1', '2', '3'], ['1', '3', '9'])).toBe('Dalry Swim Centre: +9 -2 (now: 1, 3, 9)');
  expect(routeChanges('Wee Braids Golf Course', [], [])).toBeNull();
  expect(routeChanges('Glenogle Swim Centre', ['24'], [])).toBe('Glenogle Swim Centre: -24 (now: none)');
});
