import { it, expect } from 'vitest';
import { checkLinks, detailLinks } from '../scripts/links';

const noWait = async () => {};

it('collects each Details link once, with the sessions that use it', () => {
  const links = detailLinks([
    { slots: [{ title: 'Gym Class', details: 'https://x/gym' }, { title: 'Swim', details: 'https://x/pool' }] },
    { slots: [{ title: 'Gym Class', details: 'https://x/gym' }, { title: 'Late Gym', details: 'https://x/gym' }] },
  ]);
  expect([...links.keys()]).toEqual(['https://x/gym', 'https://x/pool']);
  expect([...links.get('https://x/gym')!]).toEqual(['Gym Class', 'Late Gym']);
});

it('404 is broken; 403 and errors are retried once, and only reported broken if they then 404', async () => {
  const calls: Record<string, number> = {};
  const answers: Record<string, number[]> = { ok: [200], gone: [404], throttled: [403, 200], later404: [403, 404], stuck: [403, 403], down: [0, 0] };
  const status = async (u: string) => answers[u][(calls[u] = (calls[u] ?? -1) + 1)];
  const r = await checkLinks(Object.keys(answers), status, noWait);
  expect(r.broken).toEqual(['gone', 'later404']);
  expect(r.unchecked).toEqual(['stuck', 'down']);
  expect(calls).toEqual({ ok: 0, gone: 0, throttled: 1, later404: 1, stuck: 1, down: 1 });
});
