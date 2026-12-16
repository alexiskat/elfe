// The parts of Edinburgh Leisure's timetable API that src/data.ts and src/normalise.ts rely on.
// Each function returns human-readable problems; [] means the response still fits. Used by scripts/smoke.ts.

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const LOCAL_TIME = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;
const SOURCES = ['gladstone', 'active_in_time', 'roller']; // normalise.ts picks the time zone by source
const numeric = (x: unknown) => (typeof x === 'string' || typeof x === 'number') && String(x).trim() !== '' && Number.isFinite(Number(x));

function slotProblems(s: unknown): string[] {
  if (!isObj(s)) return ['slot: not an object'];
  const out: string[] = [];
  for (const k of ['id', 'title', 'activityGroupName', 'venue_name', 'location_name'])
    if (typeof s[k] !== 'string' && typeof s[k] !== 'number') out.push(`slot.${k}: missing`);
  for (const k of ['venuePostId', 'capacity', 'availability']) if (!numeric(s[k])) out.push(`slot.${k}: missing or not numeric`);
  for (const k of ['start_time', 'end_time']) if (!LOCAL_TIME.test(String(s[k]))) out.push(`slot.${k}: not "YYYY-MM-DD HH:MM:SS"`);
  if (!SOURCES.includes(String(s.data_source))) out.push(`slot.data_source: unknown "${String(s.data_source).replace(/[^\w-]/g, '').slice(0, 30)}"`); // upstream text: keep it inert
  if (s.data_source === 'gladstone') {
    if (!isObj(s.slot_reference) || typeof s.slot_reference.StartDateTime !== 'string') out.push('slot.slot_reference.StartDateTime: missing (gladstone)');
    if (typeof s.activity_id !== 'string') out.push('slot.activity_id: missing (gladstone)');
  }
  if (!Array.isArray(s.category) || !s.category.every((c) => isObj(c) && typeof c.slug === 'string')) out.push('slot.category: not a list of {slug}');
  return out;
}

const uniq = (xs: string[]) => [...new Set(xs)];
const slotsProblems = (slots: unknown[]) => uniq(slots.flatMap(slotProblems));

/** GET /timetable/date?post_id=…&date=… → { date, slots[] } (slots may be empty). */
export function dateProblems(body: unknown): string[] {
  if (!isObj(body)) return ['body: not an object'];
  if (!Array.isArray(body.slots)) return ['slots: not an array'];
  return slotsProblems(body.slots);
}

/** GET /timetable/initial?post_id=… → { table: [{ date, slots[] }] }, 8 days; some day should have sessions. */
export function initialProblems(body: unknown): string[] {
  if (!isObj(body)) return ['body: not an object'];
  if (!Array.isArray(body.table)) return ['table: not an array'];
  const days = body.table.filter(isObj);
  const out: string[] = [];
  if (days.some((d) => typeof d.date !== 'string')) out.push('table[].date: missing');
  if (days.some((d) => !Array.isArray(d.slots))) out.push('table[].slots: not an array');
  const slots = days.flatMap((d) => (Array.isArray(d.slots) ? d.slots : []));
  if (!slots.length) out.push('table: no sessions in any day');
  return uniq([...out, ...slotsProblems(slots)]);
}
