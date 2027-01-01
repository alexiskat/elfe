// /lessons: Edinburgh Leisure's termly coaching classes, filtered by sport, level, venue, weekday and time.
import { aboutUrl, BOOK_URL, COACHING, SPORTS, type Age, type Lesson, type LessonsData } from '../coaching';
import { html, raw, type Raw } from '../html';
import { lessonCalPath } from '../ics';
import { icons } from '../icons';
import {
  AGES, DAY_KEYS, lessonPath, lessonQuery, levelSlug, MAX_SPORTS, MON_FIRST, lessonRun, londonClock, pruneLevels, selectLessons, termLine, todayDay, venueKey, type LessonView, type LondonClock,
} from '../lessons';
import { londonDate } from '../time';
import { byArea } from '../venues';
import { layout } from './layout';
import { busPills, freshness, periodOf, withPeriods } from './list';
import { filterBar, timeDropdown, timeLabel, venueFind } from './pages';

export type LessonsResult = (LessonsData & { stale: boolean }) | null;

export const AGE_LABEL: Record<Age, string> = { under5: 'Under 5s', junior: 'Juniors', adult: 'Adults' };
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = DAY_NAME.map((d) => d.slice(0, 3));
const ALL_DAYS = [...MON_FIRST];
const LOW = 3;

// One icon per sport, on its chip and (when several sports are ticked) on each row's tag. medal: a sport they add later.
const SPORT_ICON: Record<string, string> = {
  swimming: icons.personSwimming, gymnastics: icons.personArmsSpread, tennis: icons.tennisBall, diving: icons.wavesArrowDown,
  athletics: icons.personRunning, football: icons.football, trampoline: icons.chevronsUp, basketball: icons.basketball,
  'multi-activity': icons.shapes, badminton: icons.feather, dance: icons.music, judo: icons.handFist, netball: icons.volleyball,
  pickleball: icons.paddle, snowsports: icons.snowflake,
};
export const sportIcon = (slug: string): Raw => raw(SPORT_ICON[slug] ?? icons.medal);

const sportLabel = (slug: string) => SPORTS.find((s) => s.slug === slug)?.label ?? slug;
const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} & ${xs.at(-1)}` : xs[0] ?? '');
const noun = (sports: string[]) =>
  sports.length === 1 && sports[0] === 'swimming' ? 'Swimming lessons' : `${and(sports.map(sportLabel))} classes`;

/** Every centre with classes, once, with a position for Near me when there is one. */
function venueOptions(lessons: Lesson[]) {
  const out = new Map<string, { key: string; name: string; lat: number | null; lng: number | null }>();
  for (const l of lessons) if (!out.has(venueKey(l)) || out.get(venueKey(l))!.lat === null) out.set(venueKey(l), { key: venueKey(l), name: l.venue, lat: l.lat, lng: l.lng });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A sport's class names, youngest first, then by name ("Skills 2" before "Skills 10"). */
function levelOptions(lessons: Lesson[], sport: string) {
  const out = new Map<string, Lesson>();
  for (const l of lessons) if (l.sport === sport && !out.has(levelSlug(l.name))) out.set(levelSlug(l.name), l);
  return [...out.values()].sort((a, b) => AGES.indexOf(a.age) - AGES.indexOf(b.age) || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export function levelLabel(v: LessonView, lessons: Lesson[]): string {
  const n = v.ages.length + v.levels.length;
  if (!n) return 'All levels';
  if (n > 1) return `${n} levels`;
  return v.ages.length ? AGE_LABEL[v.ages[0]] : lessons.find((l) => levelSlug(l.name) === v.levels[0])?.name ?? '1 level';
}

function venueLabel(v: LessonView, lessons: Lesson[]): string {
  if (v.venues.length > 1) return `${v.venues.length} venues`;
  return v.venues.length ? lessons.find((l) => venueKey(l) === v.venues[0])?.venue ?? '1 venue' : 'All venues';
}

/** "Swimming lessons on Thursdays", "Tennis & Judo classes on Mon, Wed & Sat", "… every day". */
export function lessonHeading(v: LessonView, lessons: Lesson[]): string {
  const days = v.days.length === 7 ? ' every day' : v.days.length === 1 ? ` on ${DAY_NAME[v.days[0]]}s` : ` on ${and(v.days.map((d) => DAY_SHORT[d]))}`;
  const at = v.venues.length ? ` at ${venueLabel(v, lessons)}` : '';
  return `${noun(v.sports)}${days}${at}`;
}

const on = (b: boolean) => (b ? raw(' checked') : '');

/** Age groups (when there's more than one) and the class names of each ticked sport. app.js swaps it when the sports change. */
function levelPanel(v: LessonView, lessons: Lesson[]): Raw {
  const groups = v.sports.map((s) => ({ sport: s, levels: levelOptions(lessons, s) })).filter((g) => g.levels.length);
  const ages = AGES.filter((a) => groups.some((g) => g.levels.some((l) => l.age === a)));
  const many = groups.length > 1;
  return html`${ages.length > 1 ? html`<div class="pills">${ages.map((a) => html`<label class="chip chip--check"><input type="checkbox" name="age" value="${a}"${on(v.ages.includes(a))}><span>${AGE_LABEL[a]}</span></label>`)}</div>` : ''}
<div class="venue-options">${groups.length ? groups.map((g) => html`${many ? html`<p class="levels__sport">${sportIcon(g.sport)}${sportLabel(g.sport)}</p>` : ''}${g.levels.map((l) => html`<label><input type="checkbox" name="level" value="${levelSlug(l.name)}"${on(v.levels.includes(levelSlug(l.name)))}><span>${l.name}</span></label>`)}`) : html`<p>No classes listed this term.</p>`}</div>`;
}

/** A plain GET form to /lessons, so it works without JS; app.js makes it live through /_frag/lessons. */
function lessonFilters(v: LessonView, lessons: Lesson[], now: Date): Raw {
  const full = v.sports.length >= MAX_SPORTS;
  const today = todayDay(now);
  return html`<form class="filters" action="/lessons" method="get" data-filters data-frag="/_frag/lessons" data-noun="classes" data-saved-key="elfe.saved.lessons" data-saved-always="sport">
<fieldset class="pills pills--days"><legend class="visually-hidden">Days</legend>
${MON_FIRST.map((d) => html`<label class="chip chip--check"><input type="checkbox" name="days" value="${DAY_KEYS[d]}"${d === today ? raw(' data-today') : ''}${on(v.days.includes(d))}><span>${DAY_SHORT[d]}${d === today ? html`<span class="chip__date"> (today)</span>` : ''}</span></label>`)}
<a class="chip chip--shortcut" href="${lessonPath({ ...v, days: ALL_DAYS }, now)}" data-every-day${v.days.length === 7 ? raw(' aria-current="true"') : ''}>All week</a>
</fieldset>
<div class="rail" data-rail><fieldset class="pills pills--sports" id="sports"><legend class="visually-hidden">Sports, up to ${MAX_SPORTS}</legend>
${SPORTS.map((s) => html`<label class="chip chip--check"><input type="checkbox" name="sport" value="${s.slug}"${on(v.sports.includes(s.slug))}${full && !v.sports.includes(s.slug) ? raw(' disabled') : ''}><span>${sportIcon(s.slug)}${s.label}</span></label>`)}
</fieldset><button type="button" class="chip rail__more" data-rail-more aria-controls="sports" aria-expanded="false" hidden><span data-rail-label></span>${raw(icons.chevron)}</button></div>
<p class="hint" id="sport-limit" data-sport-limit${full ? '' : raw(' hidden')}>Up to ${MAX_SPORTS} sports at once. Untick one to pick another.</p>
${filterBar({ spaces: v.spaces, noun: 'classes', placeholder: 'Filter classes, venues, levels…', dropdowns: [html`<details class="dropdown">
  <summary class="chip">${raw(icons.sliders)}<span data-level-label>${levelLabel(v, lessons)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel" data-levels data-sport="${v.sports.join()}">${levelPanel(v, lessons)}</div>
</details>`, timeDropdown(v), html`<details class="dropdown">
  <summary class="chip">${raw(icons.pin)}<span data-venue-label>${venueLabel(v, lessons)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel">
    <button type="button" class="chip" data-near-me hidden>${raw(icons.locate)}Near me</button>
    ${venueFind()}
    <div class="venue-options">${byArea(venueOptions(lessons), (x) => x.key).map(([area, xs]) => html`<p class="venue-area">${area}</p>${xs.map((x) => html`<label><input type="checkbox" name="venue" value="${x.key}"${x.lat !== null && x.lng !== null ? raw(` data-lat="${x.lat}" data-lng="${x.lng}"`) : ''}${on(v.venues.includes(x.key))}><span>${x.name}</span></label>`)}`)}</div>
  </div>
</details>`] })}
</form>`;
}

export function lessonSpaces(n: number | null): Raw {
  if (n === null) return html`<p class="spaces spaces--drop">Spaces unknown</p>`;
  if (n <= 0) return html`<p class="spaces spaces--full">Waitlist</p>`;
  return html`<p class="spaces spaces--${n <= LOW ? 'low' : 'ok'}">${n} ${n === 1 ? 'space' : 'spaces'} left</p>`;
}

/**
 * One class, in the timetable's card markup (so sorting, the text filter and the desktop board work as they do there).
 * `tag`: name its sport. `clock`: offer a calendar entry when the class has a session left in a known term.
 */
export function lessonCard(l: Lesson, tag = false, clock?: LondonClock): Raw {
  const [h, m] = l.start.split(':').map(Number);
  const full = l.spaces !== null && l.spaces <= 0;
  const venue = l.venueSlug ? html`<a href="/venues/${l.venueSlug}">${l.venue}</a>` : l.venue;
  const age = AGE_LABEL[l.age] + (l.asn ? ' · ASN' : '');
  const book = l.book ?? BOOK_URL;
  // spaces for sorting: unknown last (-1 sorts as most room, as drop-in does), full as 0
  return html`<li class="card" data-kind="${l.sport}" data-start="${l.start}" data-title="${l.name}" data-venue-name="${l.venue}" data-room="${age}"${l.provider ? html` data-provider="${l.provider}"` : ''} data-spaces="${l.spaces === null ? -1 : Math.max(0, l.spaces)}" data-period="${periodOf(h * 60 + m)}">
  <div class="card__time"><time datetime="${l.start}">${l.start}</time><span class="until">–<time datetime="${l.end}">${l.end}</time></span></div>
  <div class="card__body">
    <h3 class="card__title">${tag ? html`<span class="kind kind--sport" data-sport="${l.sport}">${sportIcon(l.sport)}${sportLabel(l.sport)}</span>` : ''}${l.name}</h3>
    <div class="card__meta"><span class="card__venue">${venue}</span><span class="sep"> · </span><span class="card__room">${AGE_LABEL[l.age]}${l.asn ? html` · <abbr title="For children with additional support needs">ASN</abbr>` : ''}</span>${l.note ? html`<span class="sep"> · </span><span class="card__note">${l.note}</span>` : ''}${l.provider ? html`<span class="card__provider">${l.provider}</span>` : ''}${busPills(l.venueSlug)}</div>
    ${lessonSpaces(l.spaces)}
  </div>
  <div class="card__actions">
    ${full
      ? html`<a class="btn-outline btn-waitlist" href="${book}" target="_blank" rel="noopener">${raw(icons.clock)}Join waitlist</a>`
      : html`<a class="btn-book" href="${book}" target="_blank" rel="noopener">Book ${raw(icons.external)}</a>`}
    <a class="btn-outline" href="${aboutUrl(l)}" target="_blank" rel="noopener" aria-label="Details: about ${sportLabel(l.sport)} classes">Details</a>
    ${clock && !l.provider && lessonRun(l, clock) ? html`<a class="btn-cal" href="${lessonCalPath(l)}" data-kinds="google,ics" aria-label="Add ${l.name}, ${DAY_NAME[l.day]}s at ${l.start}, to your calendar" title="Add to calendar (weekly, to the end of term)">${raw(icons.calendar)}</a>` : ''}
  </div>
</li>`;
}

const HEAD = raw('<li class="cards__head"><span data-sort="time">Time</span><span data-sort="title">Class</span><span data-sort="venue">Venue &amp; age</span><span data-sort="spaces">Spaces</span><span class="cards__actions-head">Actions</span></li>');

const breakState = (): Raw => html`<div class="empty empty--break" role="status"><p>Edinburgh Leisure isn't listing any coaching classes right now, usually a break between terms.</p><p><a class="chip" href="${COACHING}">See their coaching page →</a> for when the next term opens.</p></div>`;

const downState = (): Raw => html`<div class="empty empty--down" role="status"><p>Edinburgh Leisure's class booking system isn't answering. Probably doing lengths.</p><p><a class="chip" href="${COACHING}">See their coaching page →</a> or check back in a few minutes.</p></div>`;

/** Rows per page: a 3-sport, all-week view would otherwise be ~1,300 rows and 2.3 MB of HTML. */
export const MAX_ROWS = 300;
const dayRange = (ls: Lesson[]) => {
  const a = DAY_NAME[ls[0].day], b = DAY_NAME[ls[ls.length - 1].day];
  return a === b ? a : `${a} to ${b}`;
};

/** Heading, summary and one section per weekday. Swapped whole by app.js; the <template> carries the level options for new sports. */
export function lessonsResults(p: { view: LessonView; data: LessonsResult; now: Date }): Raw {
  const { data, now } = p;
  const lessons = data?.lessons ?? [];
  const v = pruneLevels(p.view, lessons);
  const shown = selectLessons(lessons, v);
  const rows = shown.slice(0, MAX_ROWS);
  const clock = londonClock(now); // once per page, not per row
  const q = lessonQuery(v, now);
  const cut = shown.length > rows.length
    ? html`<p class="hint" role="status">${shown.length.toLocaleString('en-GB')} classes match, showing the first ${MAX_ROWS} (${dayRange(rows)}). Pick fewer days, a venue or a level to see the rest.</p>`
    : '';
  const tags = [
    ...(v.ages.length || v.levels.length ? [levelLabel(v, lessons)] : []),
    ...(v.from !== null || v.to !== null ? [timeLabel(v)] : []),
    ...(v.venues.length ? [venueLabel(v, lessons)] : []),
    ...(v.spaces ? ['Has spaces'] : []),
  ];
  const week = v.days.length < 7 ? html` or <a href="${lessonPath({ ...v, days: ALL_DAYS }, now)}">see every day</a>` : '';
  const empty = html`<div class="empty"><p>Nae classes match. The coaches are having a cuppa.</p><p>Try another day or a wider time${week}.</p></div>`;
  return html`<div id="results-area">
<div class="results-head">
  <h1 class="page-title">${lessonHeading(v, lessons)}</h1>
  <div class="summary-row"><p class="summary"><span><span data-count>${shown.length}</span> ${shown.length === 1 ? 'class' : 'classes'}</span>${tags.map((t) => html` · <span class="tag">${t}</span>`)}</p>${q ? html`<a class="link-details" href="/lessons" data-clear>Clear filters</a>` : ''}</div>
${cut}</div>
${data?.stale ? html`<p class="banner" role="status">Couldn't reach Edinburgh Leisure's class booking system, so spaces may be out of date.</p>` : ''}
<div id="results" data-path="${lessonPath(v, now)}" data-time-label="${timeLabel(v)}" data-venue-label="${venueLabel(v, lessons)}" data-level-label="${levelLabel(v, lessons)}" data-updated="${data ? freshness([data], now) : ''}">
${MON_FIRST.map((d) => rows.filter((l) => l.day === d)).filter((ls) => ls.length).map((ls) => html`<section class="day">
<h2>${DAY_NAME[ls[0].day]}</h2>
<ul class="cards cards--lessons">${HEAD}${withPeriods(ls, (l) => +l.start.slice(0, 2) * 60 + +l.start.slice(3), (l) => lessonCard(l, v.sports.length > 1, clock))}</ul>
</section>`)}
${!data ? downState() : !lessons.length ? breakState() : shown.length ? '' : empty}
</div>
<template data-levels data-sport="${v.sports.join()}">${levelPanel(v, lessons)}</template>
</div>`;
}

export function lessonsPage(p: { view: LessonView; data: LessonsResult; now: Date; noindex: boolean }): string {
  const lessons = p.data?.lessons ?? [];
  const v = pruneLevels(p.view, lessons);
  const front = !lessonQuery(v, p.now);
  return layout({
    title: front ? 'Swimming lessons and coaching classes in Edinburgh | elfe' : `${lessonHeading(v, lessons)} in Edinburgh: times and spaces | elfe`,
    description: front
      ? "Edinburgh Leisure's swimming lessons and coaching classes (gymnastics, tennis, football and more) by day, venue and level, with spaces left and a link to book."
      : `${lessonHeading(v, lessons)}: Edinburgh Leisure's weekly coaching classes, with spaces left and a link to book.`,
    path: '/lessons',
    jsonLd: [],
    noindex: p.noindex,
    status: p.data ? freshness([p.data], p.now) : undefined,
    body: html`<p class="lede">Classes run weekly through the term. ${termLine(londonDate(p.now))} Price shown when you book.</p>
${lessonFilters(v, lessons, p.now)}
<p class="visually-hidden" aria-live="polite" data-announce></p>
${lessonsResults({ ...p, view: v })}`,
  });
}
