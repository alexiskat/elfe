import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import worker from '../src/worker';
import { findPage } from '../src/render/pages';
import { weekDays } from '../src/time';
import type { Env } from '../src/types';
import dateFixture from './fixtures/date-rcp.json';

const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const get = (path: string) => worker.fetch(new Request('https://elfe.cc' + path), {} as Env, ctx);
const wed = new Date('2026-12-16T12:00:00Z'); // a Wednesday

describe('weekDays', () => {
  it('lists the next 7 days starting today, keyed by weekday', () => {
    expect(weekDays(wed)).toEqual([
      { key: 'wed', date: '2026-12-16', label: 'Today' },
      { key: 'thu', date: '2026-12-17', label: 'Thu 17' },
      { key: 'fri', date: '2026-12-18', label: 'Fri 18' },
      { key: 'sat', date: '2026-12-19', label: 'Sat 19' },
      { key: 'sun', date: '2026-12-20', label: 'Sun 20' },
      { key: 'mon', date: '2026-12-21', label: 'Mon 21' },
      { key: 'tue', date: '2026-12-22', label: 'Tue 22' },
    ]);
  });
});

describe('findPage', () => {
  const page = findPage({ now: wed, query: new URLSearchParams('days=mon,wed,fri&what=swim&who=kids&from=12') });
  it('is a noindex page with a GET form to /find', () => {
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain('<form class="filters" action="/find" method="get"');
  });
  it('pre-ticks the days from the URL and carries each date', () => {
    expect(page).toMatch(/<input type="checkbox" name="days" value="mon" data-date="2026-12-21" checked>/);
    expect(page).toMatch(/<input type="checkbox" name="days" value="wed" data-date="2026-12-16" checked>/);
    expect(page).toMatch(/<input type="checkbox" name="days" value="tue" data-date="2026-12-22">/);
  });
  it('restores what, who and from', () => {
    expect(page).toMatch(/<input type="checkbox" name="what" value="swim" checked>/);
    expect(page).toMatch(/<input type="radio" name="who" value="kids" checked>/);
    expect(page).toMatch(/<option value="12" selected>12:00<\/option>/);
  });
  it('lists every venue as an option', () => {
    expect(page).toMatch(/<input type="checkbox" name="v" value="3272">/);
  });
  it('a bare /find starts on today + swimming', () => {
    const p = findPage({ now: wed, query: new URLSearchParams('') });
    expect(p).toMatch(/<input type="checkbox" name="what" value="swim" checked>/);
  });
  it('defaults to today when no days are given', () => {
    expect(findPage({ now: wed, query: new URLSearchParams('') })).toMatch(/value="wed" data-date="2026-12-16" checked>/);
  });
  it('has a results area, a live count and a no-JS note', () => {
    expect(page).toContain('id="results"');
    expect(page).toMatch(/class="[^"]*\bfind-count\b/);
    expect(page).toContain('<noscript>');
  });
});

describe('routes', () => {
  beforeEach(() => {
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', { default: { match: async (k: string) => store.get(String(k))?.clone(), put: async (k: string, r: Response) => { store.set(String(k), r.clone()); } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(dateFixture))));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T00:05:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('GET /find renders the panel', async () => {
    const res = await get('/find?days=fri');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('More filters');
  });
  it('GET /_frag/day/{date} returns one day of rows with filter data', async () => {
    const res = await get('/_frag/day/2026-12-17');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const body = await res.text();
    expect(body).toMatch(/^<section class="day" data-date="2026-12-17">/);
    expect(body).toMatch(/<li class="card" data-venue="3272"[^>]* data-start="2026-12-\d\dT[^"]+" data-mins="\d+" data-cats="[^"]*" data-title="[^"]+" data-venue-name="Royal Commonwealth Pool" data-room="[^"]*" data-spaces="(-1|\d+)">/);
  });
  it('rejects frag dates outside the horizon', async () => {
    expect((await get('/_frag/day/2026-12-30')).status).toBe(404);
  });
});
