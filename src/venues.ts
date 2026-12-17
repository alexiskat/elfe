// shortcut: venues.json is a snapshot; re-run `node scripts/venues.ts` when EL adds or removes a venue
import data from './venues.json';
import type { Venue } from './types';

export const venues: Venue[] = data as Venue[];
const byId = new Map(venues.map((v) => [v.postId, v]));
const bySlug = new Map(venues.map((v) => [v.slug, v]));

export const venueById = (postId: number): Venue | undefined => byId.get(postId);
export const venueBySlug = (slug: string): Venue | undefined => bySlug.get(slug);

/** The venue dropdowns' groups, in order. Keys are venue slugs; lessons-only centres too. Anything else: 'Other'. */
const AREAS: [string, string[]][] = [
  ['Leith & North', ['leith-victoria-swim-centre', 'ainslie-park-leisure-centre', 'glenogle-swim-centre', 'trinity-academy-sports-campus', 'silverknowes-golf-course']],
  ['Portobello & East', ['portobello-swim-centre', 'meadowbank-sports-centre', 'craigentinny-golf-course', 'portobello-golf-course', 'tumbles-at-portobello']],
  ['South', ['royal-commonwealth-pool', 'warrender-swim-centre', 'meadows-tennis', 'gracemount-leisure-centre', 'braid-hills-golf-course', 'wee-braids-golf-course']],
  ['West & South West', ['dalry-swim-centre', 'drumbrae-leisure-centre', 'carrick-knowe-golf-course', 'craiglockhart-leisure-tennis-centre', 'wester-hailes-high-school', 'currie-community-high-school']],
  ['Outskirts', ['edinburgh-international-climbing-arena', 'kirkliston-leisure-centre', 'queensferry-high-school']],
];
const areaBySlug = new Map(AREAS.flatMap(([a, slugs]) => slugs.map((s) => [s, a] as const)));
const AREA_ORDER = [...AREAS.map(([a]) => a), 'Other'];

/** `items` grouped by area, in AREAS order, each keeping the order it came in. */
export function byArea<T>(items: T[], slug: (x: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>(AREA_ORDER.map((a) => [a, []]));
  for (const x of items) out.get(areaBySlug.get(slug(x)) ?? 'Other')!.push(x);
  return [...out].filter(([, xs]) => xs.length);
}

/**
 * Lothian bus routes (and the tram) stopping within ~450 m of each venue, from bustimes.org stop pages, Dec 2026.
 * Day-time Lothian Buses/Lothian Country routes only: no night, X or other operators' routes. Hand-kept: check it when Lothian
 * changes its network. Ratho (HcL 67 only) and Wee Braids (no stop nearby) have none.
 */
export const BUS: Record<string, string[]> = {
  'ainslie-park-leisure-centre': ['8', '14', '19', '21', '27'],
  'braid-hills-golf-course': ['11', '15'],
  'carrick-knowe-golf-course': ['1', '2', '38', 'Tram'],
  'craigentinny-golf-course': ['19', '21', '25', '49'],
  'craiglockhart-leisure-tennis-centre': ['10', '27', '36', '45'],
  'currie-community-high-school': ['32', '44'],
  'dalry-swim-centre': ['1', '2', '3', '4', '12', '22', '22A', '25', '26', '30', '31', '33', '34', '35', '44', 'Tram'],
  'drumbrae-leisure-centre': ['1', '17', '21', '26'],
  'glenogle-swim-centre': ['24', '29', '36'],
  'gracemount-leisure-centre': ['7', '11', '18', '28', '31', '37A'],
  'kirkliston-leisure-centre': ['16', '71'],
  'leith-victoria-swim-centre': ['7', '10', '14', '16', '17', '21', '25', '35', '36', '49', 'Tram'],
  'meadowbank-sports-centre': ['4', '5', '15', '19', '25', '26', '34', '44', '45'],
  'portobello-golf-course': ['12', '21', '49'],
  'portobello-swim-centre': ['19', '26', '45'],
  'queensferry-high-school': ['43'],
  'royal-commonwealth-pool': ['2', '3', '5', '7', '8', '14', '18', '29', '30', '31', '33', '37', '47', '47B', '49'],
  'silverknowes-golf-course': ['16', '27', '29', '37'],
  'trinity-academy-sports-campus': ['7', '11', '14', '21'],
  'warrender-swim-centre': ['5', '9', '24'],
  'wester-hailes-high-school': ['3', '18', '20', '21', '30', '33'],
};
