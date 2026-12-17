// Anonymous click counts (Book, calendar, filter pills): a daily total per label. Nothing about the visitor is kept.
export interface Hit { event: 'book' | 'cal' | 'filter'; label: string }

const CAL = new Set(['google', 'outlook', 'office', 'ics']);
const FILTER = /^(days:(mon|tue|wed|thu|fri|sat|sun)|what:(swim|fitness|gym|golf)|who:kids|weekend|all|time:(morning|afternoon|evening)|near-me|save|reset-saved)$/;
const TITLE = /^[^\x00-\x1f\x7f<>"\\]{1,80}$/; // a session title; anything is possible, so only length and safe characters

/** The form body the browser beacons: e=<event>&l=<label>. null for anything we don't count. */
export function parseHit(body: string): Hit | null {
  const p = new URLSearchParams(body);
  const event = p.get('e');
  const label = (p.get('l') ?? '').trim();
  if (event === 'cal' && CAL.has(label)) return { event, label };
  if (event === 'filter' && FILTER.test(label)) return { event, label };
  if (event === 'book' && TITLE.test(label)) return { event, label };
  return null;
}

export async function recordHit(db: D1Database, hit: Hit, day: string): Promise<void> {
  await db
    .prepare('INSERT INTO clicks (day, event, label, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, event, label) DO UPDATE SET n = n + 1')
    .bind(day, hit.event, hit.label)
    .run();
}
