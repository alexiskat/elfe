// Weekly: every Details link on elfe.cc this week still opens a page on Edinburgh Leisure's site.
// Exit 1 with a report if any link 404s. Run: node scripts/links.ts   (CI: .github/workflows/links.yml)
// Sessions come from elfe.cc's own /_data/day (7 requests), not their API (23 venues x 7 days).

const SITE = 'https://elfe.cc';
const UA = { 'user-agent': 'elfe.cc link check (unofficial timetable viewer)' };
const GAP = 3_000; // their firewall starts answering 403 after ~10 quick requests
const COOL_OFF = 60_000;

type Day = { slots: { title: string; details: string }[] };

/** Each Details URL once, with the session titles that link to it. */
export function detailLinks(days: Day[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const s of days.flatMap((d) => d.slots)) {
    if (!out.has(s.details)) out.set(s.details, new Set());
    out.get(s.details)!.add(s.title);
  }
  return out;
}

/** 404/410 = broken. Anything else not 200 (403 throttling, 5xx, network: 0) gets one slower retry after a pause. */
export async function checkLinks(urls: string[], status: (url: string) => Promise<number>, wait: (ms: number) => Promise<void>) {
  const gone = (c: number) => c === 404 || c === 410;
  const broken: string[] = [];
  let retry: string[] = [];
  for (const u of urls) {
    const c = await status(u);
    if (gone(c)) broken.push(u);
    else if (c !== 200) retry.push(u);
    await wait(GAP);
  }
  if (retry.length) await wait(COOL_OFF);
  const unchecked: string[] = [];
  for (const u of retry) {
    const c = await status(u);
    if (gone(c)) broken.push(u);
    else if (c !== 200) unchecked.push(u);
    await wait(GAP * 2);
  }
  return { broken: urls.filter((u) => broken.includes(u)), unchecked };
}

if ((import.meta as { main?: boolean }).main) { // run directly (Node ≥24.2), not when tests import it
  const started = Date.now();
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const status = (url: string) => fetch(url, { headers: UA, signal: AbortSignal.timeout(20_000) }).then((r) => r.status, () => 0);
  const today = new Date();
  const dates = Array.from({ length: 7 }, (_, i) => new Date(today.getTime() + i * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }));

  const days: Day[] = [];
  for (const d of dates) {
    const res = await fetch(`${SITE}/_data/day/${d}`, { headers: UA, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) { console.log(`FAIL could not load ${SITE}/_data/day/${d}: HTTP ${res.status}`); process.exit(1); }
    days.push(await res.json());
  }
  const links = detailLinks(days);
  console.log(`Checking ${links.size} links from ${days.reduce((n, d) => n + d.slots.length, 0)} sessions, ${dates[0]} to ${dates[6]}`);

  const { broken, unchecked } = await checkLinks([...links.keys()], status, wait);
  for (const u of broken) console.log(`BROKEN ${u}\n  used by: ${[...links.get(u)!].join(', ')}`);
  for (const u of unchecked) console.log(`unchecked (still throttled or down) ${u}`);
  console.log(`${broken.length} broken, ${unchecked.length} unchecked, ${links.size - broken.length - unchecked.length} ok, in ${Math.round((Date.now() - started) / 1000)}s`);
  process.exit(broken.length ? 1 : 0);
}
