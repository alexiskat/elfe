import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cached, peek, LOOKS_MS, MAX_WAIT_MS, type Policy } from '../src/cache';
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
    expect(s.maxAge.get(K)).toBe('max-age=60'); // a failure with nothing kept is remembered for the retry minute (and `oldMs`, none here)
    s.at(2);
    await cached(s.deps, K, P, async () => [1]);
    s.at(2 + 24 * 60 + 1);
    expect((await cached(s.deps, K, P, async () => null)).value).toBeNull();
  });

  it('counts an empty list as an answer, not a failure', async () => {
    const s = setup();
    expect(await cached(s.deps, K, P, async () => [])).toMatchObject({ value: [], stale: false });
  });

  it('peek reads without loading, and says whether the copy is fresh', async () => {
    const s = setup();
    expect(await peek(s.deps, K, P)).toBeNull();
    await cached(s.deps, K, P, async () => [1]);
    expect(await peek(s.deps, K, P)).toMatchObject({ value: [1], settled: true });
    s.at(11);
    expect(await peek(s.deps, K, P)).toMatchObject({ value: [1], settled: false });
  });

  describe('just past fresh (oldMs)', () => {
    const OLD = { ...P, oldMs: 5 * 60_000, busy: true as const };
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
      expect((await cached({ ...s.deps, waitUntil: bg.waitUntil }, K, OLD, async () => [3])).value).toEqual([3]); // not the old [2]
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
      await bg.jobs.at(-1);
      expect(await cached(deps, K, OLD, async () => [9])).toMatchObject({ value: [1], stale: true });
    });
  });

  describe('after a failure', () => {
    const waits = () => { const jobs: Promise<unknown>[] = []; return { jobs, waitUntil: (p: Promise<unknown>) => { jobs.push(p); } }; };
    // a value with parts: null = failed with nothing to show, 'old' = failed, its earlier sessions kept
    type V = { parts: (string | null)[]; asked: string };
    const Q: Policy<V> = { ...P, oldMs: 5 * 60_000, part: (v) => ({ fetchedAt: v.asked, failed: v.parts.filter((x) => x === null || x === 'old').length, blank: v.parts.includes(null) }) };
    const noon = '2026-12-16T12:00:00.000Z';

    it('never serves one with a blank part past the retry minute: that visitor waits for the retry', async () => {
      const s = setup(), bg = waits(), deps = { ...s.deps, waitUntil: bg.waitUntil };
      await cached(deps, K, Q, async () => ({ parts: ['a', null], asked: noon }));
      s.at(0.5);
      expect((await cached(deps, K, Q, async () => null)).value!.parts).toEqual(['a', null]); // inside the minute: not asked
      s.at(5);
      expect((await cached(deps, K, Q, async () => ({ parts: ['a', 'b'], asked: noon }))).value!.parts).toEqual(['a', 'b']);
      expect(bg.jobs).toHaveLength(0);
    });

    it('serves one with something to show in every part at once, and retries after the response', async () => {
      const s = setup(), bg = waits(), deps = { ...s.deps, waitUntil: bg.waitUntil };
      await cached(deps, K, Q, async () => ({ parts: ['a', 'old'], asked: noon }));
      s.at(2);
      expect((await cached(deps, K, Q, async () => ({ parts: ['a', 'b'], asked: noon }))).value!.parts).toEqual(['a', 'old']);
      await Promise.all(bg.jobs);
      expect((await cached(deps, K, Q, async () => null)).value!.parts).toEqual(['a', 'b']);
    });

    it('keeps serving a good copy at once through a long outage, but waits when the last failure is long past', async () => {
      const s = setup(), bg = waits(), deps = { ...s.deps, waitUntil: bg.waitUntil }, p = { ...P, oldMs: 5 * 60_000 };
      await cached(deps, K, p, async () => [1]);
      s.at(20);
      expect((await cached(deps, K, p, async () => null)).stale).toBe(true); // this visitor waited
      for (const m of [22, 24, 26]) {
        s.at(m);
        expect(await cached(deps, K, p, async () => null)).toMatchObject({ value: [1], stale: true, fetchedAt: noon });
        expect(bg.jobs).toHaveLength((m - 20) / 2);
        await Promise.all(bg.jobs);
      }
      s.at(60);
      expect(await cached(deps, K, p, async () => [2])).toMatchObject({ value: [2], stale: false });
    });

    it('never replaces a better copy another visitor stored meanwhile, but does replace a worse one', async () => {
      const s = setup();
      const slowly = (v: V | null, meanwhile: V | null) => cached(s.deps, K, Q, async () => { await cached(s.deps, K, Q, async () => meanwhile); return v; });
      expect((await slowly(null, { parts: ['a', 'b'], asked: noon })).value!.parts).toEqual(['a', 'b']);
      expect((await cached(s.deps, K, Q, async () => null)).stale).toBe(false);
      s.store.clear();
      expect((await slowly({ parts: ['a', null], asked: noon }, { parts: ['a', 'b'], asked: noon })).value!.parts).toEqual(['a', 'b']);
      s.store.clear();
      expect((await slowly({ parts: ['a', null], asked: noon }, { parts: [null, null], asked: noon })).value!.parts).toEqual(['a', null]);
      s.store.clear();
      expect((await slowly({ parts: ['a', null], asked: noon }, null)).value!.parts).toEqual(['a', null]);
    });

    it('records a failure when the copy in the cache is only the one it started from', async () => {
      const s = setup();
      await cached(s.deps, K, P, async () => [1]);
      s.at(11);
      await cached(s.deps, K, P, async () => null);
      expect((await cached(s.deps, K, P, async () => [2])).stale).toBe(true); // remembered: not asked again
    });
  });

  describe('visitors who arrive during a busy load with nothing to show', () => {
    const busy = { ...P, busy: true as const };
    let s: ReturnType<typeof setup>, deps: Deps, loads: number;
    const takes = (t: number, v: number[] | null = [1]) => async () => { loads++; await new Promise((r) => setTimeout(r, t)); return v; };
    beforeEach(() => {
      vi.useFakeTimers({ now: Date.parse('2026-12-16T12:00:00Z') });
      s = setup(); loads = 0; deps = { ...s.deps, now: () => new Date() };
    });
    afterEach(() => { vi.useRealTimers(); });

    it.each([500, 3500, 12_000])('all wait for it, however slow (%i ms), and start none of their own', async (t) => {
      const all = [cached(deps, K, busy, takes(t))];
      for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(100); all.push(cached(deps, K, busy, takes(t))); }
      await vi.advanceTimersByTimeAsync(LOOKS_MS.at(-1)!);
      expect((await Promise.all(all)).map((r) => r.value)).toEqual(Array(5).fill([1]));
      expect(loads).toBe(1);
    });

    it.each([13_500, 19_000])('wait too when they arrive late (%i ms after it began)', async (late) => {
      cached(deps, K, busy, takes(19_500));
      await vi.advanceTimersByTimeAsync(late);
      const b = cached(deps, K, busy, takes(10));
      await vi.advanceTimersByTimeAsync(7000);
      expect((await b).value).toEqual([1]);
      expect(loads).toBe(1);
    });

    it('share its failure too', async () => {
      const all = [cached(deps, K, busy, takes(1000, null))];
      await vi.advanceTimersByTimeAsync(100);
      all.push(cached(deps, K, busy, takes(1000)), cached(deps, K, busy, takes(1000)));
      await vi.advanceTimersByTimeAsync(3000);
      expect((await Promise.all(all)).map((r) => r.stale)).toEqual([true, true, true]);
      expect(loads).toBe(1);
    });

    it('give up when it died, and it is started again 20 s after it began', async () => {
      cached(deps, K, busy, () => new Promise(() => {}));
      await vi.advanceTimersByTimeAsync(100);
      const b = cached(deps, K, busy, takes(10));
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
      expect(await b).toMatchObject({ value: null, stale: true });
      await vi.advanceTimersByTimeAsync(7000);
      const c = cached(deps, K, busy, takes(10));
      await vi.advanceTimersByTimeAsync(20);
      expect((await c).value).toEqual([1]);
    });
  });

  it('treats an entry in an older shape as missing', async () => {
    const s = setup();
    s.store.set(K, new Response(JSON.stringify({ fetchedAt: '2026-12-16T11:59:00.000Z', slots: [9] })));
    expect((await cached(s.deps, K, P, async () => [1])).value).toEqual([1]);
  });
});
