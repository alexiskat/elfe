// elfe: pure filter and sort rules for the browser (no DOM). Tested in test/core.test.ts.

const SORTS = ['time', 'title', 'venue', 'room', 'spaces'];
const WHAT_CATS = { swim: 'pool', fitness: 'fitness-classes', gym: 'gym-cardio' };
const KIDS = 'kids-family';

export const PRESETS = { morning: { from: null, to: 12 }, afternoon: { from: 12, to: 17 }, evening: { from: 17, to: null } };

const list = (p, name) => p.getAll(name).flatMap((v) => v.split(',')).filter(Boolean);
const hour = (v) => (/^\d{1,2}$/.test(v ?? '') && +v >= 0 && +v <= 23 ? +v : null);

/** URL query → filter state. Unknown or malformed values fall back to defaults. */
export function parseState(search) {
  const p = new URLSearchParams(search);
  const sort = p.get('sort');
  return {
    days: list(p, 'days'),
    from: hour(p.get('from')),
    to: hour(p.get('to')),
    what: list(p, 'what').filter((w) => w in WHAT_CATS),
    who: p.get('who') === 'kids' ? 'kids' : 'everyone',
    v: list(p, 'v'),
    sort: SORTS.includes(sort) ? sort : 'time',
    dir: p.get('dir') === 'desc' ? 'desc' : 'asc',
    q: (p.get('q') ?? '').trim(),
  };
}

/** Filter state → short query string (defaults left out), e.g. "days=mon,wed&what=swim". */
export function toQuery(s) {
  const out = [];
  const add = (k, v) => out.push(`${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`);
  if (s.days.length) add('days', s.days.join(','));
  if (s.what.length) add('what', s.what.join(','));
  if (s.who === 'kids') add('who', 'kids');
  if (s.from !== null) add('from', s.from);
  if (s.to !== null) add('to', s.to);
  if (s.v.length) add('v', s.v.join(','));
  if (s.sort !== 'time') add('sort', s.sort);
  if (s.dir !== 'asc') add('dir', s.dir);
  if (s.q) add('q', s.q);
  return out.join('&');
}

/** Does a card (its data-* values) pass the filters? Days are handled by which day rows are loaded. */
export function matches(c, s) {
  const cats = c.cats.split(' ');
  const mins = +c.mins;
  if (s.what.length && !s.what.some((w) => cats.includes(WHAT_CATS[w]))) return false;
  if (s.who === 'kids' && !cats.includes(KIDS)) return false;
  if (s.from !== null && mins < s.from * 60) return false;
  if (s.to !== null && mins >= s.to * 60) return false;
  if (s.v.length && !s.v.includes(c.venue)) return false;
  if (s.q) {
    const q = s.q.toLowerCase();
    if (![c.title, c.venueName, c.room].some((t) => t.toLowerCase().includes(q))) return false;
  }
  return true;
}

// Drop in (spaces -1) has no limit, so it counts as the most space.
const spaces = (c) => (+c.spaces < 0 ? Infinity : +c.spaces);
const KEYS = {
  time: (c) => c.start,
  title: (c) => c.title.toLowerCase(),
  venue: (c) => c.venueName.toLowerCase(),
  room: (c) => c.room.toLowerCase(),
  spaces,
};

/** Comparator for cards by a column; ties fall back to start time. */
export function compareBy(key, dir) {
  const k = KEYS[key] ?? KEYS.time;
  const sign = dir === 'desc' ? -1 : 1;
  return (a, b) => {
    const x = k(a), y = k(b);
    const primary = x < y ? -1 : x > y ? 1 : 0;
    return primary * sign || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  };
}
