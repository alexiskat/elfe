import type { Env } from './types';

// Alerts to the #elfe Slack channel through an incoming webhook (secret SLACK_WEBHOOK_URL; see docs/ci.md).
// No secret, no alert: local dev and tests never post. A failed post is logged, never thrown.
export async function slack(url: string | undefined, text: string, f: typeof fetch = fetch): Promise<void> {
  if (!url) return;
  try {
    const res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!res.ok) console.warn(`elfe: Slack answered ${res.status}`);
  } catch (e) {
    console.warn('elfe: Slack post failed', e);
  }
}

// Who answers at each host we fetch from, for the alert below. A host missing here is named by its address.
const HOSTS: Record<string, string> = {
  'www.edinburghleisure.co.uk': 'Edinburgh Leisure (timetable)',
  'edinburghleisure.gladstonego.cloud': 'Edinburgh Leisure (spaces, GladstoneGo)',
  'edinburghleisure.coursepro.co.uk': 'Edinburgh Leisure (lessons, Course Pro)',
  'api.roller.app': 'AquaDash, EICA Ratho climbing and Craiglockhart extras (Roller)',
  'midlothian.legendonlineservices.co.uk': 'Midlothian Snowsports Centre (Legend)',
  'oriam.gladstonego.cloud': 'Oriam (GladstoneGo)',
  'www.theclimbinghangar.com': 'The Climbing Hangar',
  'bookwhen.com': 'Alien Rock (Bookwhen)',
};
const MEANWHILE: Record<string, string> = { // when it isn't the last good copy
  'edinburghleisure.gladstonego.cloud': 'elfe keeps the last real spaces for up to 15 minutes, then says “Check with venue”; times still show',
};
const HOUR_MS = 3600_000;

/** Post `text` unless `key` was posted in the last hour (alertBlocked says how). 2 subrequests. */
async function hourly(db: D1Database, hook: string, key: string, text: string): Promise<void> {
  try {
    const now = Date.now();
    const { meta } = await db.prepare("INSERT INTO daily (name, fetched_at, body) VALUES (?1, ?2, '') ON CONFLICT (name) DO UPDATE SET fetched_at = ?2 WHERE fetched_at <= ?3")
      .bind(key, new Date(now).toISOString(), new Date(now - HOUR_MS).toISOString()).run();
    if (meta.changes) await slack(hook, text);
  } catch (e) {
    console.warn('elfe: alert failed', e);
  }
}

/**
 * Post each site in `hosts` (they answered 403: blocked or throttled) to Slack, at most once an hour per site, for all
 * visitors together. The hour is kept in the `daily` table, as one statement, so of many at once only one posts.
 * Costs 2 subrequests per site, so it's called last, once every copy is saved. `room`: how many are left; with too few,
 * the next blocked page load posts it. `fault`: a site that answered, or timed out, without what we need, and why.
 */
export async function alertBlocked(env: Env, hosts: Iterable<string>, room: number, fault?: { host: string; why: string }): Promise<void> {
  const { DB: db, SLACK_WEBHOOK_URL: hook } = env;
  if (!db || !hook) return;
  for (const host of hosts) {
    if ((room -= 2) < 0) return;
    await hourly(db, hook, `403:${host}`, `:no_entry: elfe: ${HOSTS[host] ?? host} answered 403 (blocked or throttled). Until it answers again, ${MEANWHILE[host] ?? 'elfe shows the last good copy where it has one'}. No more alerts about this provider for an hour.`);
  }
  if (fault && room >= 2) await hourly(db, hook, `fault:${fault.host}`, `:warning: elfe: ${HOSTS[fault.host] ?? fault.host} isn't giving elfe what it needs: ${fault.why}. Until it does, ${MEANWHILE[fault.host] ?? 'elfe shows the last good copy where it has one'}. No more alerts about this fault for an hour.`);
}
