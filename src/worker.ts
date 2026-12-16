import { buildDay, buildVenue, type Deps } from './data';
import { londonDate } from './time';
import { venues, venueById } from './venues';
import type { Env } from './types';

export const makeDeps = (): Deps => ({
  fetch: (i, init) => fetch(i, init),
  cache: caches.default,
  now: () => new Date(),
  venueIds: venues.map((v) => v.postId),
});

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
const data = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-robots-tag': 'noindex' } });

/** Dates we serve: today .. today + 7 (their API's 8-day horizon). */
function inHorizon(date: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = londonDate(now);
  const last = new Date(today + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 7);
  return date >= today && date <= last.toISOString().slice(0, 10);
}

export default {
  async fetch(req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(req.url);
    const deps = makeDeps();

    let m = pathname.match(/^\/_data\/day\/([^/]+)$/);
    if (m) return inHorizon(m[1], deps.now()) ? data(await buildDay(m[1], deps)) : data({ error: 'not found' }, 404);
    m = pathname.match(/^\/_data\/venue\/(\d+)$/);
    if (m) return venueById(+m[1]) ? data(await buildVenue(+m[1], deps)) : data({ error: 'not found' }, 404);

    return html('<!doctype html><h1>elfe</h1>');
  },
};
