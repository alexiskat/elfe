// Every request to another site goes through here: the timeout, the log line that says why one failed, and stopping
// once a site answers 403. Its own module, so provider adapters don't import data.ts (which imports them).
import type { Deps } from './data';

export const TIMEOUT_MS = 4000;
export const UA = { 'user-agent': 'elfe.cc (unofficial timetable viewer)' };

/** Log a failure with its cause, so a "Couldn't reach" banner can be traced in the Worker's logs. */
export const failed = (why: string, url: string): null => { console.warn(`elfe: upstream failed: ${why}: ${url}`); return null; };

export interface Ask { init?: RequestInit; timeoutMs?: number; as?: string } // as: the address to log, when the real one is too long

/**
 * The answer's headers and text, or null on any failure (status, timeout, network). A 403 means blocked or throttled:
 * the rest of this page load (`deps.blocked`) doesn't ask that site again, since more requests may prolong the block.
 */
export async function ask(deps: Deps, url: string, { init = {}, timeoutMs = TIMEOUT_MS, as = url }: Ask = {}): Promise<{ headers: Headers; text: string } | null> {
  const host = new URL(url).hostname;
  if (deps.blocked?.has(host)) return null;
  if (deps.spent) deps.spent.n++;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await deps.fetch(url, { ...init, headers: { ...UA, ...(init.headers as Record<string, string>) }, signal: ctrl.signal });
    if (res.status === 403) deps.blocked?.add(host);
    if (!res.ok) return failed(`HTTP ${res.status}`, as);
    return { headers: res.headers, text: await res.text() };
  } catch (e) {
    return failed(ctrl.signal.aborted ? `timed out after ${timeoutMs} ms` : `network error (${e instanceof Error ? e.message : String(e)})`, as);
  } finally {
    clearTimeout(timer);
  }
}

/** The same, parsed as JSON; null if it isn't. */
export async function askJson(deps: Deps, url: string, o: Ask = {}): Promise<unknown> {
  const res = await ask(deps, url, o);
  if (!res) return null;
  try { return JSON.parse(res.text); } catch { return failed('not JSON', o.as ?? url); }
}
