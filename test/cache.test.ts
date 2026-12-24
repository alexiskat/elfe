import { describe, it, expect } from 'vitest';
import { cached, peek, type Policy } from '../src/cache';
import type { Deps } from '../src/data';

// An in-memory Cache that counts calls; expiry is the module's job (by fetchedAt), so max-age is only recorded.
function setup() {
  const store = new Map<string, Response>();
  const maxAge = new Map<string, string>();
  let ops = 0;
  const cache = {
    match: async (k: string) => { ops++; return store.get(k)?.clone(); },
    put: async (k: string, r: Response) => { ops++; store.set(k, r.clone()); maxAge.set(k, r.headers.get('cache-control')!); },
  } as unknown as Cache;
  let t = Date.parse('2026-12-16T12:00:00Z');
  const deps = { fetch, cache, now: () => new Date(t), venueIds: [] } as Deps;
  return { deps, store, maxAge, ops: () => ops, at: (min: number) => { t = Date.parse('2026-12-16T12:00:00Z') + min * 60_000; } };
}
const P: Policy<number[]> = { freshMs: 10 * 60_000, retryMs: 60_000, keepS: 24 * 3600 };
const K = 'https://elfe.cc/_test';

describe('cache and refresh', () => {
  it('loads once, then serves the copy while fresh: one read, plus the load and one write when old', async () => {
    const s = setup();
    let loads = 0;
    const load = async () => { loads++; return [loads]; };
    expect(await cached(s.deps, K, P, load)).toEqual({ value: [1], fetchedAt: '2026-12-16T12:00:00.000Z', stale: false });
    expect(s.ops()).toBe(2); // read, write
    s.at(9);
    expect((await cached(s.deps, K, P, load)).value).toEqual([1]);
    expect(s.ops()).toBe(3); // read only
    s.at(11);
    expect((await cached(s.deps, K, P, load)).value).toEqual([2]);
    expect(loads).toBe(2);
    expect(s.maxAge.get(K)).toBe('max-age=86400');
  });

  it('after a failure serves the last copy as stale, waits retryMs before asking again, and passes it to load', async () => {
    const s = setup();
    await cached(s.deps, K, P, async () => [1]);
    s.at(20);
    const seen: (number[] | null)[] = [];
    const fail = async (last: number[] | null) => { seen.push(last); return null; };
    expect(await cached(s.deps, K, P, fail)).toEqual({ value: [1], fetchedAt: '2026-12-16T12:00:00.000Z', stale: true });
    expect(seen).toEqual([[1]]);
    s.at(20.5);
    expect((await cached(s.deps, K, P, fail)).stale).toBe(true);
    expect(seen).toHaveLength(1); // inside the retry minute: not asked
    s.at(21.5);
    expect((await cached(s.deps, K, P, async () => [2]))).toMatchObject({ value: [2], stale: false });
  });

  it('keeps the last copy only keepS from when it was fetched; with none, value is null', async () => {
    const s = setup();
    expect(await cached(s.deps, K, P, async () => null)).toEqual({ value: null, fetchedAt: '', stale: true });
    expect(s.maxAge.get(K)).toBe('max-age=60'); // a failure with nothing kept is remembered for the retry minute
    s.at(2);
    await cached(s.deps, K, P, async () => [1]);
    s.at(2 + 24 * 60 + 1);
    expect((await cached(s.deps, K, P, async () => null)).value).toBeNull();
  });

  it('counts an empty list as an answer, not a failure', async () => {
    const s = setup();
    expect(await cached(s.deps, K, P, async () => [])).toMatchObject({ value: [], stale: false });
  });

  it('lets freshness depend on the value (a partly failed day: 1 min)', async () => {
    const s = setup();
    const p: Policy<{ failed: boolean }> = { retryMs: 60_000, keepS: 86400, freshMs: (v) => (v.failed ? 60_000 : 600_000) };
    let loads = 0;
    await cached(s.deps, K, p, async () => { loads++; return { failed: true }; });
    s.at(2);
    await cached(s.deps, K, p, async () => { loads++; return { failed: false }; });
    expect(loads).toBe(2);
  });

  it('peek reads without loading, and says whether the copy is fresh', async () => {
    const s = setup();
    expect(await peek(s.deps, K, P)).toBeNull();
    await cached(s.deps, K, P, async () => [1]);
    expect(await peek(s.deps, K, P)).toEqual({ value: [1], fresh: true });
    s.at(11);
    expect(await peek(s.deps, K, P)).toEqual({ value: [1], fresh: false });
  });

  describe('just past fresh (oldMs)', () => {
    const OLD = { ...P, oldMs: 5 * 60_000 };
    const later = () => { const jobs: Promise<unknown>[] = []; return { jobs, waitUntil: (p: Promise<unknown>) => { jobs.push(p); } }; };

    it('serves the old copy at once; one visitor refreshes it in the background', async () => {
      const s = setup(), bg = later();
      const deps = { ...s.deps, waitUntil: bg.waitUntil };
      await cached(deps, K, OLD, async () => [1]);
      s.at(11);
      let loads = 0, finish = () => {};
      const slow = () => { loads++; return new Promise<number[]>((r) => { finish = () => r([2]); }); };
      expect(await cached(deps, K, OLD, slow)).toEqual({ value: [1], fetchedAt: '2026-12-16T12:00:00.000Z', stale: false }); // slow hasn't answered
      await new Promise((r) => setTimeout(r));
      expect((await cached(deps, K, OLD, slow)).value).toEqual([1]);
      expect(loads).toBe(1); // the second visitor starts nothing
      finish();
      await Promise.all(bg.jobs);
      expect((await cached(deps, K, OLD, slow)).value).toEqual([2]);
      expect(loads).toBe(1);
    });

    it('waits for a new copy when it is older than that, or when nothing can run after the response', async () => {
      const s = setup(), bg = later();
      await cached(s.deps, K, OLD, async () => [1]);
      s.at(11);
      expect((await cached(s.deps, K, OLD, async () => [2])).value).toEqual([2]); // no waitUntil
      s.at(27);
      expect((await cached({ ...s.deps, waitUntil: bg.waitUntil }, K, OLD, async () => [3])).value).toEqual([3]);
      expect(bg.jobs).toHaveLength(0);
    });

    it('tries again when a refresh died, and a failed one marks the copy out of date', async () => {
      const s = setup(), bg = later();
      const deps = { ...s.deps, waitUntil: bg.waitUntil };
      await cached(deps, K, OLD, async () => [1]);
      s.at(11);
      await cached(deps, K, OLD, () => new Promise(() => {})); // never finishes
      await new Promise((r) => setTimeout(r));
      s.at(11.6);
      await cached(deps, K, OLD, async () => null);
      await bg.jobs[1];
      expect(await cached(deps, K, OLD, async () => [9])).toMatchObject({ value: [1], stale: true });
    });
  });

  it('treats an entry in an older shape as missing', async () => {
    const s = setup();
    s.store.set(K, new Response(JSON.stringify({ fetchedAt: '2026-12-16T11:59:00.000Z', slots: [9] })));
    expect((await cached(s.deps, K, P, async () => [1])).value).toEqual([1]);
  });
});
