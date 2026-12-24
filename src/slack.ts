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
  'edinburghleisure.coursepro.co.uk': 'Edinburgh Leisure (lessons, Course Pro)',
  'api.roller.app': 'AquaDash (Roller)',
  'midlothian.legendonlineservices.co.uk': 'Midlothian Snowsports Centre (Legend)',
  'oriam.gladstonego.cloud': 'Oriam (GladstoneGo)',
  'www.theclimbinghangar.com': 'The Climbing Hangar',
  'bookwhen.com': 'Alien Rock (Bookwhen)',
};
const HOUR_MS = 3600_000;

/**
 * `f`, posting to Slack when a provider answers 403 (blocked or throttled): at most once an hour per provider, for all
 * visitors together. The hour is kept in the `daily` table, as one statement, so of many 403s at once only one posts.
 * Costs 2 subrequests per provider that answers 403 (the database, the post), after the response.
 */
export function alertOn403(f: typeof fetch, env: Env | undefined, ctx: ExecutionContext | undefined): typeof fetch {
  const { DB: db, SLACK_WEBHOOK_URL: hook } = env ?? {};
  if (!db || !hook || !ctx) return f;
  const seen = new Set<string>(); // this request's
  const alert = async (host: string) => {
    try {
      const now = Date.now();
      const { meta } = await db.prepare("INSERT INTO daily (name, fetched_at, body) VALUES (?1, ?2, '') ON CONFLICT (name) DO UPDATE SET fetched_at = ?2 WHERE fetched_at <= ?3")
        .bind(`403:${host}`, new Date(now).toISOString(), new Date(now - HOUR_MS).toISOString()).run();
      if (meta.changes) await slack(hook, `:no_entry: elfe: ${HOSTS[host] ?? host} answered 403 (blocked or throttled). Until it answers again, elfe shows the last good copy where it has one. No more alerts about this provider for an hour.`);
    } catch (e) {
      console.warn('elfe: 403 alert failed', e);
    }
  };
  return async (input, init) => {
    const res = await f(input, init);
    const host = res.status === 403 ? new URL(input instanceof Request ? input.url : String(input)).hostname : '';
    if (host && !seen.has(host)) { seen.add(host); ctx.waitUntil(alert(host)); }
    return res;
  };
}
