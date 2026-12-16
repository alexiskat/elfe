import type { WindowName } from './types';

const TZ = 'Europe/London';
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/** Calendar date (YYYY-MM-DD) in Edinburgh at this instant. */
export const londonDate = (now: Date): string => ymd.format(now);

// Date arithmetic on plain calendar dates, done in UTC so DST never shifts the day.
const addDays = (date: string, n: number): string => {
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
