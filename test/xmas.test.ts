import { it, expect, vi, afterEach } from 'vitest';
import { isChristmas } from '../src/render/xmas';
import { layout } from '../src/render/layout';
import { raw } from '../src/html';

afterEach(() => vi.useRealTimers());

it('Christmas runs 1 Dec to 6 Jan', () => {
  expect(['2026-12-01', '2026-12-25', '2026-12-31', '2027-01-01', '2027-01-06'].map(isChristmas)).toEqual([true, true, true, true, true]);
  expect(['2026-11-30', '2027-01-07', '2027-01-16', '2027-06-12', '2027-10-12'].map(isChristmas)).toEqual([false, false, false, false, false]);
});

it('pages carry the decorations only in season (London date)', () => {
  const page = () => layout({ title: 't', description: 'd', path: '/', jsonLd: [], body: raw('') });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T23:30:00Z')); // 30 Nov in London (GMT)
  expect(page()).not.toContain('xmas');
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
  expect(page()).toContain('<link rel="stylesheet" href="/xmas.css">');
  expect(page()).toContain('class="xmas-sleigh"');
  vi.setSystemTime(new Date('2027-01-07T00:30:00Z'));
  expect(page()).not.toContain('xmas');
});
