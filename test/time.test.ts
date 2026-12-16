import { it, expect } from 'vitest';
import { londonDate, windowDates, formatTime, formatDay } from '../src/time';

const d = (s: string) => new Date(s);

it('londonDate uses London midnight in BST', () => {
  expect(londonDate(d('2027-07-01T23:30:00Z'))).toBe('2027-07-02');
});
it('londonDate in GMT', () => {
  expect(londonDate(d('2026-12-16T23:30:00Z'))).toBe('2026-12-16');
});
it('today and tomorrow', () => {
  expect(windowDates('today', d('2026-12-16T12:00:00Z'))).toEqual(['2026-12-16']);
  expect(windowDates('tomorrow', d('2026-12-16T12:00:00Z'))).toEqual(['2026-12-17']);
});
it('weekend from a weekday is the coming Sat and Sun', () => {
  expect(windowDates('weekend', d('2026-12-16T12:00:00Z'))).toEqual(['2026-12-19', '2026-12-20']);
});
it('weekend on a Saturday is Sat and Sun', () => {
  expect(windowDates('weekend', d('2026-12-19T10:00:00Z'))).toEqual(['2026-12-19', '2026-12-20']);
});
it('weekend on a Sunday is just Sunday', () => {
  expect(windowDates('weekend', d('2026-12-20T10:00:00Z'))).toEqual(['2026-12-20']);
});
it('tomorrow across a month end', () => {
  expect(windowDates('tomorrow', d('2026-12-31T20:00:00Z'))).toEqual(['2027-01-01']);
});
it('formats times and days in London', () => {
  expect(formatTime('2027-07-01T13:00:00.000Z')).toBe('14:00');
  expect(formatDay('2026-12-19')).toBe('Sat 19 Dec');
});
