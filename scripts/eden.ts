// Weekly: regenerate src/providers/eden.json, Eden Rock Edinburgh's weekly classes, from their Wix booking pages.
// Run: node scripts/eden.ts   (CI: .github/workflows/eden.yml opens a PR when it changed)
// Each booking-calendar page (~1.5 MB) carries the class's schedule in Wix's warm-up data: too heavy for the
// Worker's 10 ms, so it's a snapshot like venues.json. One page per service, 2 s apart (~1 min).
// Staff names come in the same data: never read or stored.

const SITE = 'https://www.edenrockclimbing.com';
const UA = { 'user-agent': 'elfe.cc class snapshot (timetable viewer)' };
const BOOKINGS_APP = '13d21c63-b5ec-5912-8397-c3a5ddb27a97';
const EDINBURGH = /^EH20\b/; // their Loanhead centre; the same site books Newcastle and Carlisle

export interface EdenClass {
  slug: string;     // their service slug: /booking-calendar/{slug}
  title: string;    // "Adult Improver Sessions", weekday and duration dropped
  day: number;      // 0 = Sunday … 6 = Saturday
  start: string;    // "HH:MM", London
  end: string;
  from: string;     // YYYY-MM-DD, first session
  until: string;    // YYYY-MM-DD, last session
  dates?: string[]; // only these dates, when their description lists them (term dates with breaks)
  kids: boolean;
}

const london = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
const parts = (iso: string) => Object.fromEntries(london.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY = /^(mon|tues|wednes|thurs|fri|satur|sun)day\s+/i;

/** A class's title without the weekday, "-2hours" or "(Edinburgh)" its service name carries. */
export const cleanTitle = (name: string) => name.trim().replace(WEEKDAY, '').replace(/\s*-\s*\d+\s*hours?$/i, '').replace(/\s*\(edinburgh\)/i, '').replace(/\s+/g, ' ').trim();

/** Under 16 by the ages in its name ("7-12years", "3-4 years"), or a kids' word. */
export function forKids(name: string): boolean {
  const ages = name.match(/(\d{1,2})\s*-\s*(\d{1,2})\s*(?:years|yrs|y)/i);
  if (ages) return +ages[2] < 16;
  return /\b(kids?|junior|toddler|minions|mini rockers|nicas|erba)\b/i.test(name);
}

/** "09/11/26" … in their description → YYYY-MM-DD dates. */
const listedDates = (text: string) => [...text.matchAll(/\b(\d{2})\/(\d{2})\/(\d{2})\b/g)].map((m) => `20${m[3]}-${m[2]}-${m[1]}`).sort();

/** One booking-calendar page → its Edinburgh class, or null (another centre, an appointment, or not the shape we know). */
export function parseEden(slug: string, html: string): EdenClass | null {
  const m = html.match(/<script[^>]*id="wix-warmup-data"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let app: Record<string, unknown>;
  try { app = (JSON.parse(m[1]).appsWarmupData ?? {})[BOOKINGS_APP] ?? {}; } catch { return null; }
  const svc = Object.values(app).flatMap((v) => (v && typeof v === 'object' && Array.isArray((v as { services?: unknown }).services) ? (v as { services: Record<string, any>[] }).services : []))[0];
  if (!svc || svc.type !== 'CLASS' || typeof svc.name !== 'string') return null;
  const postcodes: string[] = (svc.locations ?? []).map((l: any) => String(l?.calculatedAddress?.postalCode ?? ''));
  if (!postcodes.some((p) => EDINBURGH.test(p))) return null;
  const first = svc.schedule?.firstSessionStart, last = svc.schedule?.lastSessionEnd;
  if (typeof first !== 'string' || typeof last !== 'string' || Number.isNaN(Date.parse(first)) || Number.isNaN(Date.parse(last))) return null;
  const p = parts(first), q = parts(last);
  const startMins = +p.hour * 60 + +p.minute;
  // their duration, else the last session's end time (classes without one set)
  const mins = Number(svc.schedule?.availabilityConstraints?.sessionDurations?.[0]) || +q.hour * 60 + +q.minute - startMins;
  if (!(mins > 0)) return null;
  const endMins = startMins + mins;
  const hm = (x: number) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  const from = `${p.year}-${p.month}-${p.day}`, until = `${q.year}-${q.month}-${q.day}`;
  const dates = listedDates(String(svc.description ?? '')).filter((d) => d >= from && d <= until);
  return {
    slug, title: cleanTitle(svc.name), day: DAYS.indexOf(p.weekday), start: hm(startMins), end: hm(endMins), from, until,
    ...(dates.length >= 2 ? { dates } : {}), kids: forKids(svc.name),
  };
}

if ((import.meta as { main?: boolean }).main) {
  // shortcut: getBuiltinModule, not `import 'node:fs'`, because tsc type-checks this file with Workers types only
  const proc = (globalThis as unknown as { process: { getBuiltinModule(m: string): { writeFileSync(u: URL, d: string): void } } }).process;
  const { writeFileSync } = proc.getBuiltinModule('node:fs');
  const get = async (url: string) => {
    await new Promise((r) => setTimeout(r, 2_000));
    const res = await fetch(url, { headers: UA });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.text();
  };
  const map = await get(`${SITE}/booking-services-sitemap.xml`);
  const slugs = [...map.matchAll(/<loc>[^<]*\/service-page\/([a-z0-9-]+)<\/loc>/g)].map((x) => x[1]).filter((s) => !/newcastle|carlisle/.test(s));
  if (!slugs.length) throw new Error('no services in their sitemap: did it move?');
  const today = new Date().toISOString().slice(0, 10);
  const out: EdenClass[] = [];
  for (const slug of slugs) {
    const c = parseEden(slug, await get(`${SITE}/booking-calendar/${slug}`));
    if (c && c.until >= today && c.day >= 0) out.push(c); else console.log(`skip: ${slug}`);
  }
  out.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  writeFileSync(new URL('../src/providers/eden.json', (import.meta as unknown as { url: string }).url), JSON.stringify(out, null, 1) + '\n');
  console.log(`${out.length} Eden Rock Edinburgh classes written.`);
}
