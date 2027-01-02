// The Worker `elfe-daily` (wrangler.daily.jsonc): runs the daily refresh near London. Cloudflare starts a cron anywhere
// in the world, and Roller answers 400 to requests from the US ("Date is required", with a date sent).
// A cron can't be placed, only a fetch(), so elfe's cron calls this through a service binding. It has no public address.
import { CRON_SOURCES, refreshDaily } from './providers';
import type { DailyRun, Env } from './types';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const blocked = new Set<string>();
    const deps = { fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init), cache: caches.default, now: () => new Date(), venueIds: [], db: env.DB, blocked };
    const result = await refreshDaily(deps, CRON_SOURCES[new URL(req.url).searchParams.get('cron') ?? '']); // a time not listed: every source
    return Response.json({ result, blocked: [...blocked] } satisfies DailyRun);
  },
};
