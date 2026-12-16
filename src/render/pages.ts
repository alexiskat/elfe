import { selectSlots } from '../filter';
import { html, raw } from '../html';
import { icons } from '../icons';
import { weekDays, windowDates } from '../time';
import { venues } from '../venues';
import type { Chip, DayData, Venue, WindowName } from '../types';
import { layout } from './layout';
import { CHIP_LABEL, chips, dayGroups, empty, freshness, quickFilter, staleBanner, viewPath } from './list';

const WHAT: Record<Chip, string> = { swim: 'Swimming', fitness: 'Fitness classes', gym: 'Gym sessions', kids: 'Kids & family' };
const WHEN: Record<WindowName, string> = { today: 'today', tomorrow: 'tomorrow', weekend: 'this weekend' };

/** /find link that starts from the same days and activity as the current view. */
function moreHref(w: WindowName, chip: Chip | undefined, now: Date, venue?: Venue): string {
  const dates = new Set(windowDates(w, now));
  const days = weekDays(now).filter((d) => dates.has(d.date)).map((d) => d.key);
  const q = new URLSearchParams({ days: days.join(',') });
  if (chip === 'kids') q.set('who', 'kids');
  else if (chip) q.set('what', chip);
  if (venue) q.set('v', String(venue.postId));
  return `/find?${q}`.replace(/%2C/g, ',');
}

export function windowPage(p: { window: WindowName; chip?: Chip; venue?: Venue; days: DayData[]; now: Date }): string {
  const days = p.days.map((d) => ({ date: d.date, slots: selectSlots(d.slots, { chip: p.chip, now: p.now }) }));
  const total = days.reduce((n, d) => n + d.slots.length, 0);
  const at = p.venue ? ` at ${p.venue.name}` : '';
  const heading = (p.chip ? `${WHAT[p.chip]} ${WHEN[p.window]}` : `What's on ${WHEN[p.window]}`) + at;
  const title = p.chip
    ? `${heading}${at ? '' : ' in Edinburgh'}: times and spaces | elfe`
    : `${heading}${at ? '' : ' in Edinburgh'}: swims, classes and gym | elfe`;
  const description = `${total} upcoming Edinburgh Leisure sessions ${WHEN[p.window]}${p.chip ? ` (${WHAT[p.chip].toLowerCase()})` : ''}, with live spaces and a link to book. Unofficial and fast.`;

  const body = html`${chips(p.window, p.chip, moreHref(p.window, p.chip, p.now, p.venue), p.venue)}
<h1 class="page-title">${heading}</h1>
${freshness(p.days, p.now)}
${staleBanner(p.days)}
${total ? html`${quickFilter()}${dayGroups(days, p.window === 'weekend')}` : empty(p.window, p.chip, p.venue)}`;

  return layout({ title, description, path: viewPath(p.window, p.chip, p.venue), jsonLd: [], body });
}

const list = (q: URLSearchParams, name: string) => q.getAll(name).flatMap((v) => v.split(',')).filter(Boolean);
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06:00 .. 22:00
const pad = (h: number) => String(h).padStart(2, '0') + ':00';

/** /find: the More filters panel. Results are filled in by app.js from /_frag/day/{date}. */
export function findPage(p: { now: Date; query: URLSearchParams }): string {
  const q = p.query;
  const week = weekDays(p.now);
  const pickedDays = new Set(list(q, 'days'));
  if (![...pickedDays].some((k) => week.some((d) => d.key === k))) pickedDays.add(week[0].key);
  const what = new Set(list(q, 'what'));
  if (![...q.keys()].length) what.add('swim'); // a bare /find starts on today + swimming, like the home page
  const who = q.get('who') === 'kids' ? 'kids' : 'everyone';
  const v = new Set(list(q, 'v'));
  const from = q.get('from') ?? '';
  const to = q.get('to') ?? '';
  const on = (b: boolean) => (b ? raw(' checked') : '');
  const sel = (b: boolean) => (b ? raw(' selected') : '');
  const hourSelect = (name: string, value: string, anyLabel: string) => html`<select name="${name}" id="f-${name}">
<option value=""${sel(value === '')}>${anyLabel}</option>${HOURS.map((h) => html`<option value="${h}"${sel(value === String(h))}>${pad(h)}</option>`)}
</select>`;

  const body = html`${chips(null, undefined, '/find')}
<h1 class="page-title">More filters</h1>
<p class="lede">Pick days, times and what you fancy. Results update as you tap.</p>
<div class="find">
<form class="filters" action="/find" method="get" data-find-form>
  <fieldset>
    <legend>Days</legend>
    <div class="chips">${week.map((d) => html`<label class="chip chip--check"><input type="checkbox" name="days" value="${d.key}" data-date="${d.date}"${on(pickedDays.has(d.key))}><span>${d.label}</span></label>`)}</div>
  </fieldset>
  <fieldset>
    <legend>Time</legend>
    <div class="chips">
      <button type="button" class="chip" data-preset="morning">Morning</button>
      <button type="button" class="chip" data-preset="afternoon">Afternoon</button>
      <button type="button" class="chip" data-preset="evening">Evening</button>
    </div>
    <div class="time-range">
      <label for="f-from">From</label>${hourSelect('from', from, 'Any time')}
      <label for="f-to">Until</label>${hourSelect('to', to, 'Any time')}
    </div>
  </fieldset>
  <fieldset>
    <legend>What</legend>
    <div class="chips">${(['swim', 'fitness', 'gym'] as Chip[]).map((c) => html`<label class="chip chip--check"><input type="checkbox" name="what" value="${c}"${on(what.has(c))}><span>${CHIP_LABEL[c]}</span></label>`)}</div>
  </fieldset>
  <fieldset>
    <legend>Who</legend>
    <div class="chips">
      <label class="chip chip--check"><input type="radio" name="who" value="everyone"${on(who === 'everyone')}><span>Everyone</span></label>
      <label class="chip chip--check"><input type="radio" name="who" value="kids"${on(who === 'kids')}><span>Kids</span></label>
    </div>
  </fieldset>
  <fieldset>
    <legend>Where</legend>
    <details class="venues-pick">
      <summary class="chip">${raw(icons.pin)}<span data-venue-summary>${v.size ? `${v.size} venue${v.size === 1 ? '' : 's'}` : 'All venues'}</span></summary>
      <div class="venues-pick__list">${venues.map((x) => html`<label><input type="checkbox" name="v" value="${x.postId}"${on(v.has(String(x.postId)))}>${x.name}</label>`)}</div>
    </details>
  </fieldset>
  <div class="filters__actions">
    <a class="link-details" href="/find">Reset</a>
    <button type="submit" class="btn-book find-count">Show sessions</button>
  </div>
</form>
<div class="find-results">
  ${quickFilter()}
  <div id="results" aria-live="polite" aria-busy="false"></div>
  <noscript><div class="empty"><p>More filters needs JavaScript. The <a href="/">plain timetable</a> works without it.</p></div></noscript>
</div>
</div>`;

  return layout({
    title: 'More filters: pick days, times and activities | elfe',
    description: 'Find Edinburgh Leisure sessions by day, time, activity, age and venue. Unofficial and fast.',
    path: '/find',
    jsonLd: [],
    body,
    noindex: true,
  });
}

export function notFoundPage(): string {
  return layout({
    title: 'Not found | elfe',
    description: 'That page does not exist.',
    path: '/404',
    jsonLd: [],
    body: html`<h1 class="page-title">Not found</h1><div class="empty"><p>This page is as missing as a free lane at 6pm.</p><a class="chip" href="/">Back to today →</a></div>`,
  });
}
