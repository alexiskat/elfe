// Live check of elfe.cc and of the upstream API fields we depend on. Exit 1 with a report on any problem.
// Run: node scripts/smoke.ts   (CI: .github/workflows/smoke.yml, and after each deploy)
import { bookingProblems, coachingProblems, dateProblems, initialProblems } from './contract.ts';

const SITE = 'https://elfe.cc';
const API = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable';
const BOOKING = 'https://edinburghleisure.gladstonego.cloud/api'; // src/booking.ts
const COACHING = 'https://edinburghleisure.coursepro.co.uk/api/booking/all-classes'; // src/coaching.ts
const RCP = 3272; // Royal Commonwealth Pool: open every day but Christmas
const UA = { 'user-agent': 'elfe.cc smoke check (unofficial timetable viewer)' };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); // YYYY-MM-DD

const get = (url: string, redirect: 'follow' | 'manual' = 'follow') => fetch(url, { headers: UA, redirect, signal: AbortSignal.timeout(20_000) });
async function json(url: string): Promise<unknown> {
  const res = await get(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * /lessons opens on today's Swimming lessons: dozens of classes on any weekday (other sports can have none on a day,
 * so only the default view is checked). Rows are the <li class="card"> that src/render/lessons.ts writes.
 */
export function lessonsProblems(status: number, html: string): string[] {
  if (status !== 200) return [`HTTP ${status}`];
  const problems: string[] = [];
  if (!/Lessons (&amp;|&) coaching/.test(html)) problems.push('no "Lessons & coaching" link'); // escaped or literal
  // a break between terms lists no classes at all: that's their data, not a fault
  if (html.split('<li class="card"').length - 1 < 1 && !html.includes('empty--break')) problems.push(html.includes('empty--down') ? 'their coaching system is down (no classes, nothing cached)' : 'no class rows');
  return problems;
}

/**
 * Other providers' daily data (src/providers): each row stored, and within 48 h, so a cron that died is noticed.
 * The site lists every row its crons write (null if never stored), so a new daily provider is checked too.
 */
export function dailyProblems(ages: unknown, now: Date): string[] {
  if (!ages || typeof ages !== 'object') return ['no answer'];
  if ('error' in ages) return [`no daily data: ${String((ages as { error: unknown }).error)}`];
  const rows = Object.keys(ages);
  if (!rows.length) return ['no daily rows listed'];
  return rows.flatMap((k) => {
    const at = (ages as Record<string, unknown>)[k];
    if (typeof at !== 'string') return [`${k}: never refreshed (run the cron or stage.yml: docs/ci.md)`];
    const hours = (now.getTime() - Date.parse(at)) / 3_600_000;
    return hours > 48 || Number.isNaN(hours) ? [`${k}: last refreshed ${at}, over 48 h ago`] : [];
  });
}

const checks: Record<string, () => Promise<string[]>> = {
  'elfe.cc home': async () => {
    const res = await get(`${SITE}/`);
    return res.status === 200 ? [] : [`HTTP ${res.status}`];
  },
  // A whole week at the Royal Commonwealth Pool: never empty, even on 24 Dec when tomorrow is Christmas
  // (and "/" is today's swims, which can be empty by late evening).
  'elfe.cc venue week has sessions': async () => {
    const res = await get(`${SITE}/venues/royal-commonwealth-pool`);
    const cards = (await res.text()).split('<li class="card"').length - 1;
    return res.status !== 200 ? [`HTTP ${res.status}`] : cards ? [] : ['no session cards'];
  },
  'elfe.cc lessons page has classes': async () => {
    const res = await get(`${SITE}/lessons`);
    return lessonsProblems(res.status, await res.text());
  },
  'www.elfe.cc → elfe.cc': async () => {
    const res = await get('https://www.elfe.cc/x?y=1', 'manual');
    const loc = res.headers.get('location');
    return res.status === 301 && loc === `${SITE}/x?y=1` ? [] : [`got ${res.status} → ${loc}`];
  },
  'upstream /timetable/date': async () => dateProblems(await json(`${API}/date?post_id=${RCP}&date=${today}`)),
  'upstream /timetable/initial': async () => initialProblems(await json(`${API}/initial?post_id=${RCP}&load_by_venue=false`)),
  'booking site spaces': async () => {
    const { slots } = (await json(`${API}/date?post_id=${RCP}&date=${today}`)) as { slots: Record<string, unknown>[] };
    const ids = [...new Set(slots.filter((s) => s.data_source === 'gladstone' && String(s.capacity) !== '-1').map((s) => String(s.activity_id)))];
    if (!ids.length) return []; // Christmas Day
    const headers = { ...UA, 'x-use-sso': '1', accept: 'application/json' };
    const anon = await fetch(`${BOOKING}/samlauthentication/anonymous`, { headers, signal: AbortSignal.timeout(20_000) });
    const cookie = anon.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const res = await fetch(`${BOOKING}/availability/V2/sessions?webBookableOnly=true&activityIds=${ids.map(encodeURIComponent).join(',')}&dateFrom=${today}T00:00:00.000Z&dateTo=${today}T23:59:59.999Z`,
      { headers: { ...headers, cookie }, signal: AbortSignal.timeout(20_000) });
    return res.ok ? bookingProblems(await res.json(), ids) : [`HTTP ${res.status}`];
  },
  'upstream coaching /all-classes': async () => {
    await new Promise((r) => setTimeout(r, 3000)); // their firewalls throttle quick requests
    return coachingProblems(await json(COACHING));
  },
};
// Scheduled runs only (smoke.yml): right after a first deploy the daily data is empty until the cron runs.
if (process.argv.includes('--daily')) checks['elfe.cc daily data fresh'] = async () => dailyProblems(await json(`${SITE}/_data/daily`), new Date());

if ((import.meta as { main?: boolean }).main) { // test/smoke.test.ts imports lessonsProblems without running the checks
  let failed = false;
  for (const [name, check] of Object.entries(checks)) {
    const problems = await check().catch((e: Error) => [String(e.message ?? e)]);
    failed ||= problems.length > 0;
    console.log(problems.length ? `FAIL ${name}\n${problems.map((p) => `  - ${p}`).join('\n')}` : `ok   ${name}`);
  }
  process.exit(failed ? 1 : 0);
}
