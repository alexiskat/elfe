import type { WindowName } from './types';

const TZ = 'Europe/London';
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/** Calendar date (YYYY-MM-DD) in Edinburgh at this instant. */
export const londonDate = (now: Date): string => ymd.format(now);

// Date arithmetic on plain calendar dates, done in UTC so DST never shifts the day.
export const addDays = (date: string, n: number): string => {
  const t = new Date(date + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

export function windowDates(w: WindowName, now: Date): string[] {
  const today = londonDate(now);
  if (w === 'today') return [today];
  if (w === 'tomorrow') return [addDays(today, 1)];
  const dow = new Date(today + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
  if (dow === 0) return [today];
  const sat = addDays(today, (6 - dow + 7) % 7);
  return [sat, addDays(sat, 1)];
}

export const formatTime = (iso: string): string => hm.format(new Date(iso));
export const formatDay = (date: string): string => dayFmt.format(new Date(date + 'T00:00:00Z')).replace(',', '');

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

/** Today and the next 6 days (their API's horizon), each with its weekday key, date and a short label. */
export function weekDays(now: Date): { key: WeekdayKey; date: string; label: string }[] {
  const today = londonDate(now);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const key = WEEKDAY_KEYS[new Date(date + 'T00:00:00Z').getUTCDay()];
    return { key, date, label: i === 0 ? 'Today' : formatDay(date).replace(/ \w+$/, '') };
  });
}

/** Minutes since midnight in Edinburgh, for time-of-day filtering. */
export const londonMinutes = (iso: string): number => {
  const [h, m] = formatTime(iso).split(':').map(Number);
  return h * 60 + m;
};
