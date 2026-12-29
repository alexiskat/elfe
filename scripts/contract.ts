// The parts of Edinburgh Leisure's timetable API (src/data.ts, src/normalise.ts) and coaching API (src/coaching.ts) we rely on.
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

/**
 * GladstoneGo GET /api/availability/V2/sessions → [{ id, locations: [{ slots: [{ startTime, availability: { inCentre } }] }] }],
 * used by src/booking.ts. `ids`: the activities asked for, all on today's timetable. If this breaks, elfe quietly shows the feed's older counts.
 */
export function bookingProblems(body: unknown, ids: string[]): string[] {
  if (!Array.isArray(body)) return ['body: not a list'];
  const ok = (a: unknown) => isObj(a) && ids.includes(String(a.id)) && Array.isArray(a.locations) && a.locations.some((l) => isObj(l) && Array.isArray(l.slots)
    && l.slots.some((s) => isObj(s) && !Number.isNaN(Date.parse(String(s.startTime))) && isObj(s.availability) && typeof s.availability.inCentre === 'number'));
  const n = body.filter(ok).length;
  return n * 2 >= ids.length ? [] : [`spaces for only ${n} of ${ids.length} activities`];
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const minutes = (x: unknown) => isNum(x) && x >= 0 && x <= 24 * 60;

function classProblems(c: unknown, centres: Obj, groups: Obj): string[] {
  if (!isObj(c)) return ['class: not an object'];
  const out: string[] = [];
  for (const k of ['id', 'ce', 'cg', 'sz', 'av']) if (!isNum(c[k])) out.push(`class.${k}: missing or not a number`);
  if (typeof c.name !== 'string' || !c.name.trim()) out.push('class.name: missing');
  if (!(Number.isInteger(c.d) && (c.d as number) >= 0 && (c.d as number) <= 6)) out.push('class.d: not a weekday 0-6');
  for (const k of ['s', 'e']) if (!minutes(c[k])) out.push(`class.${k}: not minutes after midnight`);
  if (!Array.isArray(c.l) || !c.l.every(isNum)) out.push('class.l: not a list of node ids');
  for (const k of ['lt', 'ln']) if (c[k] !== null && !isNum(c[k])) out.push(`class.${k}: not a number or null`);
  if (isNum(c.ce) && typeof centres[c.ce] !== 'string') out.push('class.ce: not in centres');
  if (isNum(c.cg) && typeof groups[c.cg] !== 'string') out.push('class.cg: not in courseGroups');
  return out;
}

/** Course Pro GET /api/booking/all-classes → { centres, courseGroups, nodes, classes[] }, used by src/coaching.ts. */
/** The sport groups elfe has a chip for: SPORTS in src/coaching.ts (a test keeps the two in step; node can't import src here). */
export const KNOWN_SPORTS = ['Swimming', 'Gymnastics', 'Tennis', 'Diving', 'Athletics', 'Football', 'Trampoline', 'Basketball', 'Multi Activity', 'Badminton', 'Dance', 'Judo', 'Netball'];

export function coachingProblems(body: unknown): string[] {
  if (!isObj(body)) return ['body: not an object'];
  const out: string[] = [];
  for (const k of ['centres', 'courseGroups', 'nodes']) if (!isObj(body[k])) out.push(`${k}: not an object`);
  if (isObj(body.nodes) && !Object.values(body.nodes).every(isNum)) out.push('nodes: values are not node ids');
  if (!Array.isArray(body.classes)) return [...out, 'classes: not an array'];
  // no 'classes: empty' problem: between terms they can list none, and /lessons says so
  const centres = isObj(body.centres) ? body.centres : {}, groups = isObj(body.courseGroups) ? body.courseGroups : {};
  const used = uniq(body.classes.flatMap((c) => (isObj(c) && typeof groups[String(c.cg)] === 'string' ? [String(groups[String(c.cg)]).trim()] : [])));
  const fresh = used.filter((g) => !KNOWN_SPORTS.includes(g)).map((g) => `new sport "${g}": it's hidden on /lessons until it's added to SPORTS in src/coaching.ts (and KNOWN_SPORTS here)`);
  return uniq([...out, ...fresh, ...body.classes.flatMap((c) => classProblems(c, centres, groups))]);
}
