// Monthly: the Lothian bus routes and the tram near each venue (src/bus.json) still match bustimes.org.
// Exit 1 with a report of what changed. Run: node scripts/bus.ts   (CI: .github/workflows/bus.yml)
// ~27 requests to bustimes.org's public API and stop map, 1 s apart.

const API = 'https://bustimes.org';
const UA = { 'user-agent': 'elfe.cc bus route check' };
const OPERATORS = ['LOTH', 'NELB']; // Lothian Buses, Lothian Country
const TRAM = 'EDTR'; // Edinburgh Trams
const RADIUS = 450; // metres, about a 5-minute walk
// the nearest stops are ~550 m away, and Edinburgh Leisure's own pages name those routes
const FAR: Record<string, number> = { 'braid-hills-golf-course': 600, 'craigentinny-golf-course': 600 };

export interface Stop { lat: number; lng: number; services: string[] }
interface At { lat: number; lng: number }

/** Day-time routes only: no night (N), express (X), Hogmanay (H) or Airlink 100. */
export const counts = (line: string) => !/^[NXH]/.test(line) && line !== '100';

/** Numeric order ("7" before "22A" before "47B"), the tram last. */
export const sortRoutes = (r: string[]) =>
  [...r].sort((a, b) => +(a === 'Tram') - +(b === 'Tram') || parseInt(a) - parseInt(b) || a.localeCompare(b));

// Equirectangular: plenty for a few hundred metres.
const metres = (a: At, b: At) => {
  const r = Math.PI / 180;
  return Math.hypot((b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), (b.lat - a.lat) * r) * 6_371_000;
};

/** The routes `lines` (and any of the `trams`, as "Tram") calling at a stop within `radius` m of `at`. */
export function routesNear(stops: Stop[], at: At, radius: number, lines: Set<string>, trams: Set<string>): string[] {
  const out = new Set<string>();
  for (const s of stops) {
    if (metres(s, at) > radius) continue;
    for (const l of s.services) {
      if (trams.has(l)) out.add('Tram');
      else if (lines.has(l) && counts(l)) out.add(l);
    }
  }
  return sortRoutes([...out]);
}

/** One report line when a venue's routes changed, else null. */
export function routeChanges(name: string, was: string[], now: string[]): string | null {
  const added = now.filter((r) => !was.includes(r)), gone = was.filter((r) => !now.includes(r));
  if (!added.length && !gone.length) return null;
  return `${name}: ${[...added.map((r) => `+${r}`), ...gone.map((r) => `-${r}`)].join(' ')} (now: ${now.join(', ') || 'none'})`;
}

if ((import.meta as { main?: boolean }).main) { // run directly (Node ≥24.2), not when tests import it
  // shortcut: getBuiltinModule, not `import 'node:fs'`, because tsc type-checks this file with Workers types only
  const proc = (globalThis as unknown as { process: { exitCode?: number; getBuiltinModule(m: string): { readFileSync(u: URL, e: string): string } } }).process;
  const { readFileSync } = proc.getBuiltinModule('node:fs');
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../src/${f}`, (import.meta as unknown as { url: string }).url), 'utf8'));
  const venues: { slug: string; name: string; lat: number; lng: number }[] = [...read('venues.json'), ...read('venues-other.json')];
  const bus: Record<string, string[]> = read('bus.json');
  const pause = () => new Promise((r) => setTimeout(r, 1_000));
  const get = async <T>(path: string): Promise<T> => {
    await pause();
    const res = await fetch(API + path, { headers: UA });
    if (!res.ok) throw new Error(`bustimes.org ${path}: HTTP ${res.status}`);
    return (await res.json()) as T;
  };
  const lineNames = async (op: string) => {
    const out = new Set<string>();
    for (let next: string | null = `/api/services/?format=json&limit=200&operator=${op}`; next;) {
      const page: { next: string | null; results: { line_name: string }[] } = await get(next);
      for (const s of page.results) out.add(s.line_name);
      next = page.next && page.next.replace(API, '');
    }
    return out;
  };

  const lines = new Set<string>();
  for (const op of OPERATORS) for (const l of await lineNames(op)) lines.add(l);
  const trams = await lineNames(TRAM);
  if (lines.size < 20) throw new Error(`only ${lines.size} Lothian routes on bustimes.org: the API changed?`);

  const changes: string[] = [];
  for (const v of venues) {
    const radius = FAR[v.slug] ?? RADIUS;
    const dLat = radius / 111_320, dLng = dLat / Math.cos((v.lat * Math.PI) / 180);
    const map: { features: { geometry: { coordinates: [number, number] }; properties: { services?: string[] } }[] } =
      await get(`/stops.json?ymax=${v.lat + dLat}&xmax=${v.lng + dLng}&ymin=${v.lat - dLat}&xmin=${v.lng - dLng}`);
    const stops = map.features.map((f) => ({ lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], services: f.properties.services ?? [] }));
    const c = routeChanges(v.name, bus[v.slug] ?? [], routesNear(stops, v, radius, lines, trams));
    if (c) changes.push(c);
  }

  if (!changes.length) console.log(`All ${venues.length} venues' bus routes match bustimes.org.`);
  else {
    console.log(`${changes.length} venue(s) have different bus routes on bustimes.org (+ new, - gone):\n`);
    for (const c of changes) console.log(`  ${c}`);
    proc.exitCode = 1;
  }
}
