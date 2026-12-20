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
