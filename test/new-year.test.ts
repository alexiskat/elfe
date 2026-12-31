import { it, expect, vi, afterEach } from 'vitest';
import { layout } from '../src/render/layout';
import { raw } from '../src/html';

afterEach(() => vi.useRealTimers());

it('greets the New Year once a page, until 6 Jan 2027 (London date), and never again', () => {
  const greetings = (now: string) => {
    vi.setSystemTime(new Date(now));
    return layout({ title: 't', description: 'd', path: '/', jsonLd: [], body: raw('') }).split('Happy New Year <b>2027</b>').length - 1;
  };
  vi.useFakeTimers({ toFake: ['Date'] });
  expect(['2026-12-31T12:00:00Z', '2027-01-06T23:30:00Z', '2027-01-07T00:30:00Z', '2027-12-25T12:00:00Z'].map(greetings)).toEqual([1, 1, 0, 0]);
});
