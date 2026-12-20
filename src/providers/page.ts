import type { Deps } from '../data';
import { TIMEOUT_MS, UA } from '../upstream';

/** GET a provider's HTML page; null on any failure. For the daily cron, so it allows twice the usual timeout. */
export async function page(deps: Deps, url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS * 2);
  try {
    const res = await deps.fetch(url, { headers: UA, signal: ctrl.signal });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
