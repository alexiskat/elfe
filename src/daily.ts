// The Worker `elfe-daily` (wrangler.daily.jsonc): reads other providers' sites near London. Cloudflare starts a cron
// anywhere in the world, and Roller answers 400 to requests from the US ("Date is required", with a date sent).
// A cron can't be placed, only a fetch(), so elfe's cron calls this through a service binding, once per row (or part of
// one), and stores what comes back. It has no public address and no database.
import { readRow } from './providers';
import type { DailyRead } from './types';

export default {
  async fetch(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams, blocked = new Set<string>();
    const deps = { fetch: (i: RequestInfo | URL, init?: RequestInit) => fetch(i, init), cache: caches.default, now: () => new Date(), venueIds: [], blocked };
    const body = await readRow(deps)(q.get('row') ?? '', Number(q.get('part')));
    return Response.json({ body, blocked: [...blocked] } satisfies DailyRead);
  },
};
