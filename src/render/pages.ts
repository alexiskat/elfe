import { selectSlots } from '../filter';
import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { formatDay, weekDays, windowDates } from '../time';
import { venues } from '../venues';
import { matchSlot, viewQuery, WHATS, type View, type What } from '../view';
import type { DayData } from '../types';
import { websiteJsonLd } from '../seo';
import { layout } from './layout';
import { CHIP_ICON, CHIP_LABEL, daySection, freshness, quickFilter, staleBanner } from './list';

const NOUN: Record<What, string> = { swim: 'Swimming', fitness: 'Fitness classes', gym: 'Gym sessions', golf: 'Golf tee times' };
const PRESETS = { morning: [null, 12], afternoon: [12, 17], evening: [17, null] } as const;
const pad = (h: number) => String(h).padStart(2, '0') + ':00';
const href = (v: View, now: Date) => { const q = viewQuery(v, now); return q ? `/?${q}` : '/'; };
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function when(v: View, now: Date): string {
  const week = weekDays(now);
  if (same(v.days, [week[0].date])) return 'today';
  if (same(v.days, [week[1].date])) return 'tomorrow';
  if (same(v.days, windowDates('weekend', now))) return 'this weekend';
  return v.days.length === 1 ? `on ${formatDay(v.days[0])}` : `on ${v.days.length} days`;
}

export function heading(v: View, now: Date): string {
  const noun = v.what.length ? v.what.map((w) => NOUN[w]).join(' & ') : v.kids ? 'Kids & family' : "What's on";
  const kids = v.kids && v.what.length ? ' for kids' : '';
  const at = v.venues.length === 1 ? ` at ${v.venues[0].name}` : v.venues.length ? ` at ${v.venues.length} venues` : '';
  return `${noun}${kids} ${when(v, now)}${at}`;
}

export function timeLabel(v: View): string {
  for (const [name, [from, to]] of Object.entries(PRESETS)) if (v.from === from && v.to === to) return name[0].toUpperCase() + name.slice(1);
  if (v.from !== null && v.to !== null) return `${pad(v.from)}–${pad(v.to)}`;
  if (v.from !== null) return `From ${pad(v.from)}`;
  if (v.to !== null) return `Until ${pad(v.to)}`;
  return 'Any time';
}

export const venueLabel = (v: View): string =>
  v.venues.length === 1 ? v.venues[0].name : v.venues.length ? `${v.venues.length} venues` : 'All venues';

function tags(v: View): string[] {
  const out: string[] = v.what.map((w) => CHIP_LABEL[w]);
  if (!v.what.length && !v.kids) out.push('Everything');
  if (v.kids) out.push('Kids');
  if (v.from !== null || v.to !== null) out.push(timeLabel(v));
  if (v.venues.length) out.push(venueLabel(v));
  return out;
}

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06:00 .. 22:00
function hourSelect(name: 'from' | 'to', value: number | null): Raw {
  const sel = (b: boolean) => (b ? raw(' selected') : '');
  return html`<select name="${name}" id="f-${name}"><option value=""${sel(value === null)}>Any time</option>${HOURS.map((h) => html`<option value="${h}"${sel(value === h)}>${pad(h)}</option>`)}</select>`;
}

/** The filter form. A plain GET form to "/", so it works without JS; app.js makes it live. */
function filters(v: View, now: Date): Raw {
  const on = (b: boolean) => (b ? raw(' checked') : '');
  const current = (b: boolean) => (b ? raw(' aria-current="true"') : '');
  const weekend = windowDates('weekend', now);
  return html`<form class="filters" action="/" method="get" data-filters>
<input type="hidden" name="days" value=""><input type="hidden" name="what" value="">
<fieldset class="pills pills--days"><legend class="visually-hidden">Days</legend>
${weekDays(now).map((d) => html`<label class="chip chip--check"><input type="checkbox" name="days" value="${d.key}"${weekend.includes(d.date) ? raw(' data-weekend') : ''}${on(v.days.includes(d.date))}><span>${d.label}</span></label>`)}
<a class="chip chip--shortcut" href="${href({ ...v, days: weekend }, now)}" data-weekend-link${current(same(v.days, weekend))}>Weekend</a>
</fieldset>
<fieldset class="pills"><legend class="visually-hidden">Activity</legend>
${WHATS.map((w) => html`<label class="chip chip--check"><input type="checkbox" name="what" value="${w}"${on(v.what.includes(w))}><span>${CHIP_ICON[w]}${CHIP_LABEL[w]}</span></label>`)}
<label class="chip chip--check"><input type="checkbox" name="who" value="kids"${on(v.kids)}><span>${CHIP_ICON.kids}Kids</span></label>
<a class="chip" href="${href({ ...v, what: [], kids: false }, now)}" data-all${current(!v.what.length && !v.kids)}>All</a>
</fieldset>
<div class="filterbar">
<details class="dropdown">
  <summary class="chip">${raw(icons.clock)}<span data-time-label>${timeLabel(v)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel">
    <div class="pills">${Object.keys(PRESETS).map((p) => html`<button type="button" class="chip" data-preset="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`)}</div>
    <div class="time-range"><label for="f-from">From</label>${hourSelect('from', v.from)}<label for="f-to">Until</label>${hourSelect('to', v.to)}</div>
  </div>
</details>
<details class="dropdown">
  <summary class="chip">${raw(icons.pin)}<span data-venue-label>${venueLabel(v)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel">
    <button type="button" class="chip" data-near-me hidden>${raw(icons.locate)}Near me</button>
    <div class="venue-options">${venues.map((x) => html`<label><input type="checkbox" name="venue" value="${x.slug}" data-lat="${x.lat}" data-lng="${x.lng}"${on(v.venues.some((y) => y.postId === x.postId))}><span>${x.name}</span></label>`)}</div>
  </div>
</details>
<noscript><button class="btn-book" type="submit">Show sessions</button></noscript>
</div>
</form>`;
}

function emptyState(v: View, now: Date): Raw {
  const week = weekDays(now);
  if (same(v.days, [week[0].date])) {
    return html`<div class="empty"><p>Nothing left today. Even the pool's gone home.</p><a class="chip" href="${href({ ...v, days: [week[1].date] }, now)}">See tomorrow →</a></div>`;
  }
  return html`<div class="empty"><p>Nothing matches. Even the lifeguards are bored.</p><p>Try another day, a wider time, or <a href="/today">everything today</a>.</p></div>`;
}

/**
 * Heading, summary and the day sections. `days` are the first N of view.days (what the server fetched);
 * the rest render as placeholders the browser fills from /_frag/day/{date}. Swapped whole by app.js.
 */
export function resultsArea(p: { view: View; days: DayData[]; now: Date }): Raw {
  const { view: v, now } = p;
  const q = viewQuery(v, now);
  const shown = p.days.map((d) => ({ date: d.date, slots: selectSlots(d.slots, { now }).filter((s) => matchSlot(s, v)) }));
  const pending = v.days.slice(p.days.length);
  const total = shown.reduce((n, d) => n + d.slots.length, 0);
  const many = v.days.length > 1;
  const labels = new Map(weekDays(now).map((d) => [d.date, d.label]));
  const dates = v.days.length === 1 ? formatDay(v.days[0]) : v.days.map((d) => labels.get(d)).join(', ');
  return html`<div id="results-area">
<div class="results-head">
  <h1 class="page-title">${heading(v, now)}</h1>
  <div class="summary-row"><p class="summary"><span>${dates}</span> · <span data-count>${pending.length ? '…' : total}</span> ${total === 1 && !pending.length ? 'session' : 'sessions'} · ${tags(v).map((t) => html`<span class="tag">${t}</span>`)}</p>${q ? html`<a class="link-details" href="/" data-clear>Clear filters</a>` : ''}</div>
</div>
${staleBanner(p.days)}
<div id="results" data-query="${q}" data-time-label="${timeLabel(v)}" data-venue-label="${venueLabel(v)}" data-updated="${freshness(p.days, now)}">
${shown.filter((d) => d.slots.length).map((d) => daySection(d.date, d.slots, many))}
${pending.map((date) => html`<section class="day day--pending" data-date="${date}" data-src="/_frag/day/${date}${q ? `?${q}` : ''}">
<h2>${formatDay(date)}</h2><div class="skeleton"></div><div class="skeleton"></div>
<noscript><p><a href="${href({ ...v, days: [date] }, now)}">Show ${formatDay(date)}</a></p></noscript>
</section>`)}
${!total && !pending.length ? emptyState(v, now) : ''}
</div>
</div>`;
}

export function homePage(p: { view: View; days: DayData[]; now: Date; path: string; noindex: boolean }): string {
  const h = heading(p.view, p.now);
  const all = !p.view.what.length && !p.view.kids;
  return layout({
    title: `${h}${p.view.venues.length ? '' : ' in Edinburgh'}: ${all ? 'swims, classes and gym' : 'times and spaces'} | elfe`,
    description: `${h}: Edinburgh Leisure sessions with live spaces and a link to book. Unofficial and fast.`,
    path: p.path,
    jsonLd: p.path === '/' ? [websiteJsonLd()] : [],
    noindex: p.noindex,
    status: freshness(p.days, p.now),
    body: html`${filters(p.view, p.now)}
${quickFilter()}
${resultsArea(p)}`,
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
