// elfe: pure sort and text-filter rules for the browser (no DOM). Tested in test/core.test.ts.
// Everything else (days, activity, time, venues) is filtered on the server.

const SORTS = ['time', 'title', 'venue', 'room', 'spaces'];

/** URL query → { sort, dir, q }. Unknown values fall back to time, ascending, no text. */
export function readSort(search) {
  const p = new URLSearchParams(search);
  const sort = p.get('sort');
  return { sort: SORTS.includes(sort) ? sort : 'time', dir: p.get('dir') === 'desc' ? 'desc' : 'asc', q: (p.get('q') ?? '').trim() };
}

/** { sort, dir, q } → query string with defaults left out. */
export function sortQuery(s) {
  const out = [];
  if (s.sort !== 'time') out.push(`sort=${s.sort}`);
  if (s.dir !== 'asc') out.push(`dir=${s.dir}`);
  if (s.q) out.push(`q=${encodeURIComponent(s.q)}`);
  return out.join('&');
}

/**
 * Save filters: the filter form's entries plus the text filter → the query the page opens with next time.
 * Days are left out on purpose: a saved view always starts at today. Same filters, same string.
 * `always` is written even when empty: on the timetable, no activity ticked means every one, not the Swim default.
 */
export function savedQuery(entries, q, always = 'what') {
  const vals = (name) => entries.filter(([n, v]) => n === name && v).map(([, v]) => v);
  const p = new URLSearchParams();
  p.set(always, vals(always).join(','));
  for (const name of new Set(entries.map(([n]) => n))) if (name !== always && name !== 'days' && vals(name).length) p.set(name, vals(name).join(','));
  if (q) p.set('q', q);
  return p.toString().replace(/%2C/g, ','); // readable /?what=fitness,gym, as the server writes it
}

// Lower case, no punctuation: "rpm" finds "R.P.M.", "strength bal" finds "Strength & Bal".
const fold = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

/** Does a card (its data-* values) contain the typed text in activity, venue, room, tag, class or provider? */
export function matchesText(c, q) {
  const t = fold(q ?? '');
  if (!t) return true;
  return [c.title, c.venueName, c.room, c.tag ?? '', c.sub ?? '', c.provider ?? ''].some((x) => fold(x).includes(t));
}

/** Fewest typos (a wrong, missing, extra or swapped letter) between `q` and the start of `word`: "comonw" is 1 from "commonwealth". */
function typos(q, word) {
  let before = [], row = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= q.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (q[i - 1] === word[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && q[i - 1] === word[j - 2] && q[i - 2] === word[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return Math.min(...row);
}

/**
 * Find a venue: which `names` fit the typed text, every typed word in any order. Names spelled that way win; only when
 * there are none, `close` ones: 1 typo in a word of 4 to 6 letters, 2 in a longer one, none in a shorter one.
 */
export function findNames(names, q) {
  const typed = fold(q).split(' ').filter(Boolean);
  const exact = names.map((n) => typed.every((t) => fold(n).includes(t)));
  if (exact.includes(true)) return { shown: exact, close: false };
  const near = (t, w) => typos(t, w) <= (t.length < 4 ? 0 : t.length < 7 ? 1 : 2);
  const shown = names.map((n) => typed.every((t) => fold(n).split(' ').some((w) => near(t, w))));
  return { shown, close: shown.includes(true) };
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

/**
 * Near me: the closest row ({ d, only }) with something in the ticked activities. `only` = the activities a golf
 * course, theatre, cinema or museum is for, "event,exhibition"; the other venues don't have it. Rows sorted by d.
 */
export function nearest(rows, what) {
  const single = new Set(rows.flatMap((r) => r.only?.split(',') ?? [undefined]));
  return rows.find((r) => (r.only ? r.only.split(',').some((w) => what.includes(w)) : !what.length || what.some((w) => !single.has(w)))) ?? rows[0];
}

/** Lessons' sports rail: how many chips ({ left, right }) aren't fully inside the visible box. `fade` px at the right
 * edge count as hidden too, since the fade makes a chip there unreadable. */
export function cutOff(box, chips, fade = 8) {
  return chips.filter((c) => c.right > box.right - fade || c.left < box.left).length;
}

/** The "+N more" pill for `n` cut-off sports: hidden when nothing is cut off, "Show less" while the rail is open. */
export function railPill(open, n) {
  return { hidden: !open && !n, expanded: String(open), label: open ? 'Show less' : `+${n} more` };
}
