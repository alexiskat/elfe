// Live check of elfe.cc and of the upstream API fields we depend on. Exit 1 with a report on any problem.
// Run: node scripts/smoke.ts   (CI: .github/workflows/smoke.yml, and after each deploy)
import { dateProblems, initialProblems } from './contract.ts';

const SITE = 'https://elfe.cc';
const API = 'https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable';
const RCP = 3272; // Royal Commonwealth Pool: open every day but Christmas
const UA = { 'user-agent': 'elfe.cc smoke check (unofficial timetable viewer)' };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); // YYYY-MM-DD

const get = (url: string, redirect: RequestRedirect = 'follow') => fetch(url, { headers: UA, redirect, signal: AbortSignal.timeout(20_000) });
async function json(url: string): Promise<unknown> {
  const res = await get(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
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
  'www.elfe.cc → elfe.cc': async () => {
    const res = await get('https://www.elfe.cc/x?y=1', 'manual');
    const loc = res.headers.get('location');
    return res.status === 301 && loc === `${SITE}/x?y=1` ? [] : [`got ${res.status} → ${loc}`];
  },
  'upstream /timetable/date': async () => dateProblems(await json(`${API}/date?post_id=${RCP}&date=${today}`)),
  'upstream /timetable/initial': async () => initialProblems(await json(`${API}/initial?post_id=${RCP}&load_by_venue=false`)),
};

let failed = false;
for (const [name, check] of Object.entries(checks)) {
  const problems = await check().catch((e: Error) => [String(e.message ?? e)]);
  failed ||= problems.length > 0;
  console.log(problems.length ? `FAIL ${name}\n${problems.map((p) => `  - ${p}`).join('\n')}` : `ok   ${name}`);
}
process.exit(failed ? 1 : 0);
