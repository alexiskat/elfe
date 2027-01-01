// shortcut: venues.json is a snapshot; re-run `node scripts/venues.ts` when EL adds or removes a venue
import data from './venues.json';
import other from './venues-other.json';
import bus from './bus.json';
import type { Venue } from './types';

// Edinburgh Leisure's venues, then other providers' (hand-kept: climbing walls, the ski slope, theatres, cinemas).
export const venues: Venue[] = [...(data as Venue[]), ...(other as Venue[])];
const byId = new Map(venues.map((v) => [v.postId, v]));
const bySlug = new Map(venues.map((v) => [v.slug, v]));

/** Edinburgh Leisure's leisure venues: fetched and cached together as one day. */
export const MAIN_VENUES: Venue[] = venues.filter((v) => !v.golf && !v.provider);
/** The golf courses' ids: fetched and cached together, apart from the 17 leisure venues. */
export const GOLF_IDS: number[] = venues.filter((v) => v.golf).map((v) => v.postId);

export const venueById = (postId: number): Venue | undefined => byId.get(postId);
export const venueBySlug = (slug: string): Venue | undefined => bySlug.get(slug);

/** The venue dropdowns' groups, in order. Keys are venue slugs; lessons-only centres too. Anything else: 'Other'. */
const AREAS: [string, string[]][] = [
  ['Leith & North', ['alien-rock', 'alien-bloc', 'goldenacre', 'leith-victoria-swim-centre', 'ainslie-park-leisure-centre', 'glenogle-swim-centre', 'trinity-academy-sports-campus', 'silverknowes-golf-course', 'national-museums-collection-centre', 'lauriston-castle']],
  ['Portobello & East', ['climbing-hangar-edinburgh', 'portobello-swim-centre', 'meadowbank-sports-centre', 'craigentinny-golf-course', 'portobello-golf-course', 'tumbles-at-portobello']],
  ['City Centre', ['filmhouse', 'traverse-theatre', 'kings-theatre', 'festival-theatre', 'studio-theatre', 'royal-lyceum-theatre', 'bedlam-theatre', 'scotsman-picturehouse', 'national-museum-of-scotland', 'national-war-museum', 'national-library-of-scotland', 'city-art-centre', 'museum-of-edinburgh', 'dynamic-earth', 'dovecot-studios', 'fruitmarket', 'royal-scottish-academy']],
  ['South', ['dominion-cinema', 'church-hill-theatre', 'royal-commonwealth-pool', 'warrender-swim-centre', 'meadows-tennis', 'gracemount-leisure-centre', 'braid-hills-golf-course', 'wee-braids-golf-course']],
  ['West & South West', ['world-of-football-corn-exchange', 'tynecastle-park', 'dalry-swim-centre', 'drumbrae-leisure-centre', 'carrick-knowe-golf-course', 'craiglockhart-leisure-tennis-centre', 'wester-hailes-high-school', 'currie-community-high-school']],
  ['Outskirts', ['edinburgh-international-climbing-arena', 'eden-rock-edinburgh', 'midlothian-snowsports-centre', 'oriam', 'kirkliston-leisure-centre', 'queensferry-high-school']],
];
const areaBySlug = new Map(AREAS.flatMap(([a, slugs]) => slugs.map((s) => [s, a] as const)));
/** The venue's area name from AREAS, e.g. "South"; undefined for 'Other'. */
export const areaOf = (slug: string): string | undefined => areaBySlug.get(slug);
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
 * changes its network (scripts/bus.ts checks monthly). Ratho (HcL 67 only) and Wee Braids (no stop nearby) have none.
 */
export const BUS: Record<string, string[]> = bus;
