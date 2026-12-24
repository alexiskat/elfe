import type { Deps } from '../data';
import { ask, TIMEOUT_MS } from '../upstream';

/** GET a provider's HTML page; null on any failure. For the daily cron, so it allows twice the usual timeout. */
export const page = async (deps: Deps, url: string): Promise<string | null> => (await ask(deps, url, { timeoutMs: TIMEOUT_MS * 2 }))?.text ?? null;
