import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import { parseHit, recordHit } from '../src/hits';
import worker from '../src/worker';
import type { Env } from '../src/types';

describe('parseHit', () => {
  const p = (e: string, l: string) => parseHit(new URLSearchParams({ e, l }).toString());
  it('accepts the three kinds of click', () => {
    expect(p('book', 'Aqua Fit')).toEqual({ event: 'book', label: 'Aqua Fit' });
    expect(p('cal', 'google')).toEqual({ event: 'cal', label: 'google' });
    expect(p('filter', 'days:sat')).toEqual({ event: 'filter', label: 'days:sat' });
    for (const l of ['what:golf', 'who:kids', 'weekend', 'all', 'time:evening', 'near-me', 'save', 'reset-saved']) expect(p('filter', l)).not.toBeNull();
  });
  it('rejects anything else', () => {
    expect(p('view', 'x')).toBeNull();
    expect(p('cal', 'yahoo')).toBeNull();
    expect(p('filter', 'days:funday')).toBeNull();
    expect(p('book', '')).toBeNull();
    expect(p('book', 'x'.repeat(81))).toBeNull();
    expect(p('book', 'a<script>')).toBeNull();
    expect(p('book', 'line\nbreak')).toBeNull();
  });
});

it('recordHit adds one to the day total', async () => {
  const calls: unknown[][] = [];
  const db = { prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ run: async () => { calls.push([sql, ...args]); } }) }) } as unknown as D1Database;
  await recordHit(db, { event: 'cal', label: 'google' }, '2026-12-19');
  expect(calls).toEqual([[
    'INSERT INTO clicks (day, event, label, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, event, label) DO UPDATE SET n = n + 1',
    '2026-12-19', 'cal', 'google',
  ]]);
});

describe('worker', () => {
  let pending: Promise<unknown>[];
  const ctx = () => ({ waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} }) as unknown as ExecutionContext;
  const post = (body: string, env: Partial<Env>, origin = 'https://elfe.cc') =>
    worker.fetch(new Request('https://elfe.cc/_hit', { method: 'POST', body, headers: { origin, 'content-type': 'application/x-www-form-urlencoded' } }), env as Env, ctx());
  beforeEach(() => {
    pending = [];
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', { default: { match: async (k: string) => store.get(String(k))?.clone(), put: async (k: string, r: Response) => { store.set(String(k), r.clone()); } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ date: '2026-12-16', slots: [] }))));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('POST /_hit records the click after responding', async () => {
    const run = vi.fn(async (..._a: unknown[]) => ({}));
    const DB = { prepare: () => ({ bind: (...a: unknown[]) => ({ run: () => run(...a) }) }) } as unknown as D1Database;
    const res = await post('e=cal&l=google', { DB });
    expect(res.status).toBe(204);
    await Promise.all(pending);
    expect(run).toHaveBeenCalledWith('2026-12-16', 'cal', 'google');
  });
  it('POST /_hit refuses other sites, junk and other methods', async () => {
    expect((await post('e=cal&l=google', {}, 'https://evil.example')).status).toBe(403);
    expect((await post('e=cal&l=yahoo', {})).status).toBe(400);
    expect((await post('e=book&l=' + 'x'.repeat(2000), {})).status).toBe(400);
    expect((await worker.fetch(new Request('https://elfe.cc/_hit'), {} as Env, ctx())).status).toBe(405);
  });
  it('POST /_hit stops reading a streamed body (no content-length) after 1000 bytes', async () => {
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { pulls++; c.enqueue(new TextEncoder().encode('e=book&l=' + 'x'.repeat(500))); } }); // endless
    const req = new Request('https://elfe.cc/_hit', { method: 'POST', body, headers: { origin: 'https://elfe.cc' }, duplex: 'half' } as RequestInit);
    expect((await worker.fetch(req, {} as Env, ctx())).status).toBe(400);
    expect(pulls).toBeLessThan(10);
  });
  it('without a database, clicks are accepted and dropped (local dev, tests)', async () => {
    expect((await post('e=cal&l=google', {})).status).toBe(204);
  });

  it('adds the Web Analytics beacon to pages only when a token is configured', async () => {
    const token = 'a'.repeat(32);
    const page = await (await worker.fetch(new Request('https://elfe.cc/'), { CF_BEACON_TOKEN: token } as Env, ctx())).text();
    expect(page).toContain(`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${token}"}'></script></body>`);
    const frag = await (await worker.fetch(new Request('https://elfe.cc/_frag/results'), { CF_BEACON_TOKEN: token } as Env, ctx())).text();
    expect(frag).not.toContain('cloudflareinsights');
    expect(await (await worker.fetch(new Request('https://elfe.cc/'), {} as Env, ctx())).text()).not.toContain('cloudflareinsights');
    expect(await (await worker.fetch(new Request('https://elfe.cc/'), { CF_BEACON_TOKEN: "x'><script>" } as Env, ctx())).text()).not.toContain('cloudflareinsights');
  });
});
