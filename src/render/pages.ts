import { selectSlots } from '../filter';
import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { formatDay, weekDays, windowDates } from '../time';
import { byArea, venues } from '../venues';
import { fetchPlan, MAIN_VENUES, matchSlot, viewPath, viewQuery, WHATS, type View, type What } from '../view';
import type { DayData, Venue } from '../types';
import { websiteJsonLd } from '../seo';
import { layout, SITE } from './layout';
import { CHIP_ICON, CHIP_LABEL, daySection, EVENING, freshness, NOON, quickFilter, staleBanner } from './list';
import { openRow } from './open';

const NOUN: Record<What, string> = { swim: 'Swimming', fitness: 'Fitness classes', gym: 'Gym sessions', climb: 'Climbing', snow: 'Snowsports', golf: 'Golf tee times' };
const PRESETS = { morning: [null, NOON], afternoon: [NOON, EVENING], evening: [EVENING, null] } as const; // also the rows' time-of-day dividers
const pad = (h: number) => String(h).padStart(2, '0') + ':00';
const href = (v: View, now: Date) => { const q = viewQuery(v, now); return q ? `/?${q}` : '/'; };
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function when(v: View, now: Date): string {
  const week = weekDays(now);
  if (same(v.days, [week[0].date])) return 'today';
  if (same(v.days, [week[1].date])) return 'tomorrow';
  if (same(v.days, windowDates('weekend', now))) return 'this weekend';
  if (same(v.days, week.map((d) => d.date))) return 'this week';
  return v.days.length === 1 ? `on ${formatDay(v.days[0])}` : `on ${v.days.length} days`;
}

export function heading(v: View, now: Date): string {
  const noun = v.what.length ? v.what.map((w) => NOUN[w]).join(' & ') : v.kids ? 'Kids & family' : "What's on";
  const kids = v.kids && v.what.length ? ' for kids' : '';
  const at = v.venues.length === 1 ? ` at ${v.venues[0].name}` : v.venues.length ? ` at ${v.venues.length} venues` : '';
  return `${noun}${kids} ${when(v, now)}${at}`;
}

export function timeLabel(v: Pick<View, 'from' | 'to'>): string {
  for (const [name, [from, to]] of Object.entries(PRESETS)) if (v.from === from && v.to === to) return name[0].toUpperCase() + name.slice(1);
  if (v.from !== null && v.to !== null) return `${pad(v.from)}–${pad(v.to)}`;
  if (v.from !== null) return `From ${pad(v.from)}`;
  if (v.to !== null) return `Until ${pad(v.to)}`;
  return 'Any time';
}

export const venueLabel = (v: View): string =>
  v.venues.length === 1 ? v.venues[0].name : v.venues.length ? `${v.venues.length} venues` : 'All venues';

function tags(v: View): Raw[] {
  const out: string[] = [];
  if (!v.what.length && !v.kids) out.push('Everything');
  if (v.kids) out.push('Kids');
  if (v.from !== null || v.to !== null) out.push(timeLabel(v));
  if (v.venues.length) out.push(venueLabel(v));
  if (v.spaces) out.push('Has spaces');
  // type tags take their row colour (app.css .kind--*)
  return [...v.what.map((w) => html`<span class="tag tag--kind kind--${w}">${CHIP_LABEL[w]}</span>`), ...out.map((t) => html`<span class="tag">${t}</span>`)];
}

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06:00 .. 22:00
function hourSelect(name: 'from' | 'to', value: number | null): Raw {
  const sel = (b: boolean) => (b ? raw(' selected') : '');
  return html`<select name="${name}" id="f-${name}"><option value=""${sel(value === null)}>Any time</option>${HOURS.map((h) => html`<option value="${h}"${sel(value === h)}>${pad(h)}</option>`)}</select>`;
}

/** Time presets and from/until hours. Shared with the lessons page. */
export const timeDropdown = (v: Pick<View, 'from' | 'to'>): Raw => html`<details class="dropdown">
  <summary class="chip">${raw(icons.clock)}<span data-time-label>${timeLabel(v)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel">
    <div class="pills">${Object.keys(PRESETS).map((p) => html`<button type="button" class="chip" data-preset="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`)}</div>
    <div class="time-range"><label for="f-from">From</label>${hourSelect('from', v.from)}<label for="f-to">Until</label>${hourSelect('to', v.to)}</div>
  </div>
</details>`;

/** Save view (app.js reveals it). Shared with the lessons page, which saves under its own key. */
export const savedBox = (): Raw => html`<div class="saved" data-saved hidden>
  <button type="button" class="chip" data-save title="elfe opens with these filters next time. The day always starts at today.">${raw(icons.bookmark)}${raw(icons.bookmarkCheck)}<span data-save-label>Save view</span></button>
  <button type="button" class="link-details" data-forget aria-label="Reset filters and forget the saved view" hidden>Reset</button>
</div>`;

/** "Has spaces" as a switch: hides full sessions; drop-ins and unknown counts stay. Shared with the lessons page. */
export const spacesSwitch = (checked: boolean): Raw => html`<label class="switch"><input type="checkbox" role="switch" name="spaces" value="1"${checked ? raw(' checked') : ''}><span class="switch__track" aria-hidden="true"></span>Has spaces</label>`;

/** The third filter row: dropdowns, Has spaces, the text filter, then Save view on the right. */
export const filterBar = (p: { dropdowns: Raw[]; spaces: boolean; placeholder?: string; noun: string }): Raw => html`<div class="filterbar">
${p.dropdowns}
${spacesSwitch(p.spaces)}
${quickFilter(p.placeholder)}
${savedBox()}
<noscript><button class="btn-book" type="submit">Show ${p.noun}</button></noscript>
</div>`;

/** The filter form. A plain GET form to "/", so it works without JS; app.js makes it live. */
function filters(v: View, now: Date): Raw {
  const on = (b: boolean) => (b ? raw(' checked') : '');
  const current = (b: boolean) => (b ? raw(' aria-current="true"') : '');
  const weekend = windowDates('weekend', now);
  return html`<form class="filters" action="/" method="get" data-filters>
<input type="hidden" name="days" value=""><input type="hidden" name="what" value="">
<fieldset class="pills pills--days"><legend class="visually-hidden">Days</legend>
${weekDays(now).map((d, i) => html`<label class="chip chip--check"><input type="checkbox" name="days" value="${d.key}"${weekend.includes(d.date) ? raw(' data-weekend') : ''}${on(v.days.includes(d.date))}><span>${i ? d.label : html`Today<span class="chip__date"> (${formatDay(d.date).replace(/ \w+$/, '')})</span>`}</span></label>`)}
<a class="chip chip--shortcut" href="${href({ ...v, days: weekend }, now)}" data-weekend-link${current(same(v.days, weekend))}>Weekend</a>
</fieldset>
<fieldset class="pills"><legend class="visually-hidden">Activity</legend>
${WHATS.map((w) => html`<label class="chip chip--check"><input type="checkbox" name="what" value="${w}"${on(v.what.includes(w))}><span>${CHIP_ICON[w]}${CHIP_LABEL[w]}</span></label>`)}
<label class="chip chip--check"><input type="checkbox" name="who" value="kids"${on(v.kids)}><span>${CHIP_ICON.kids}Kids</span></label>
<a class="chip" href="${href({ ...v, what: [], kids: false }, now)}" data-all${current(!v.what.length && !v.kids)}>All</a>
</fieldset>
${filterBar({ spaces: v.spaces, noun: 'sessions', dropdowns: [timeDropdown(v), html`<details class="dropdown">
  <summary class="chip">${raw(icons.pin)}<span data-venue-label>${venueLabel(v)}</span>${raw(icons.chevron)}</summary>
  <div class="dropdown__panel">
    <button type="button" class="chip" data-near-me hidden>${raw(icons.locate)}Near me</button>
    <div class="venue-options">${byArea(venues, (x) => x.slug).map(([area, xs]) => html`<p class="venue-area">${area}</p>${xs.map((x) => html`<label><input type="checkbox" name="venue" value="${x.slug}" data-lat="${x.lat}" data-lng="${x.lng}"${x.golf ? ' data-golf' : ''}${on(v.venues.some((y) => y.postId === x.postId))}><span>${x.name}</span></label>`)}`)}</div>
  </div>
</details>`] })}
</form>`;
}

// Every venue this view needs failed and nothing was cached: no point listing 17 names.
function allDown(v: View, days: DayData[]): boolean {
  const plan = fetchPlan(v);
  const ids = [...(plan.main ? MAIN_VENUES.map((x) => x.postId) : []), ...plan.ids];
  return days.length > 0 && ids.length > 0 && days.every((d) => !d.slots.length && ids.every((id) => d.staleVenues.includes(id)));
}

function downState(v: View): Raw {
  const official = v.venues.length === 1 ? v.venues[0].url : 'https://www.edinburghleisure.co.uk/venues/';
  return html`<div class="empty empty--down" role="status"><p>Edinburgh Leisure's timetable isn't answering. Probably in the sauna.</p><p><a class="chip" href="${official}">Try the official timetable →</a> or check back in a minute.</p></div>`;
}

function emptyState(v: View, now: Date): Raw {
  const week = weekDays(now);
  if (same(v.days, [week[0].date])) {
    return html`<div class="empty"><p>Nothing left today. Even the pool's gone home.</p><a class="chip" href="${href({ ...v, days: [week[1].date] }, now)}">See tomorrow →</a></div>`;
  }
  return html`<div class="empty"><p>Nae sessions match. Even the lifeguards are scunnered.</p><p>Try another day, a wider time, or <a href="/today">everything today</a>.</p></div>`;
}

/**
 * Heading, summary and the day sections. `days` are the first N of view.days (what the server fetched);
 * the rest render as placeholders the browser fills from /_frag/day/{date}. Swapped whole by app.js.
 */
export function resultsArea(p: { view: View; days: DayData[]; now: Date }): Raw {
  const { view: v, now } = p;
  const q = viewQuery(v, now);
  const shown = p.days.map((d) => ({ date: d.date, slots: selectSlots(d.slots, { now }).filter((s) => matchSlot(s, v)), open: openRow(d.date, v, now) }));
  const pending = v.days.slice(p.days.length);
  const total = shown.reduce((n, d) => n + d.slots.length, 0);
  const many = v.days.length > 1;
  const down = allDown(v, p.days);
  const labels = new Map(weekDays(now).map((d) => [d.date, d.label]));
  const dates = v.days.length === 1 ? formatDay(v.days[0]) : v.days.map((d) => labels.get(d)).join(', ');
  return html`<div id="results-area">
<div class="results-head">
  <h1 class="page-title">${heading(v, now)}</h1>
  <div class="summary-row"><p class="summary"><span>${dates}</span> · <span data-count>${pending.length ? '…' : total}</span> ${total === 1 && !pending.length ? 'session' : 'sessions'} · ${tags(v)}</p>${q ? html`<a class="link-details" href="/" data-clear>Clear filters</a>` : ''}</div>
  ${v.what.includes('swim') || v.kids ? html`<a class="lessons-link" href="/lessons">Looking for swimming lessons? →</a>` : ''}
</div>
${down ? '' : staleBanner(p.days)}
<div id="results" data-query="${q}" data-path="${viewPath(v, now)}" data-time-label="${timeLabel(v)}" data-venue-label="${venueLabel(v)}" data-updated="${freshness(p.days, now)}">
${shown.filter((d) => d.slots.length || d.open).map((d) => daySection(d.date, d.slots, many, v.what.length ? v.what : [...WHATS], d.open))}
${pending.map((date) => html`<section class="day day--pending" data-date="${date}" data-src="/_frag/day/${date}${q ? `?${q}` : ''}">
<h2>${formatDay(date)}</h2><div class="skeleton"></div><div class="skeleton"></div>
<noscript><p><a href="${href({ ...v, days: [date] }, now)}">Show ${formatDay(date)}</a></p></noscript>
</section>`)}
${down ? downState(v) : !total && !pending.length && !shown.some((d) => d.open) ? emptyState(v, now) : ''}
</div>
</div>`;
}

/** schema.org place for a venue page: golf courses as GolfCourse, the rest as SportsActivityLocation. */
export const venueJsonLd = (x: Venue): object => ({
  '@context': 'https://schema.org',
  '@type': x.golf ? 'GolfCourse' : 'SportsActivityLocation',
  name: x.name,
  url: `${SITE}/venues/${x.slug}`,
  sameAs: x.url,
  // Some venues (Ratho, Kirkliston, Queensferry, Currie) aren't in Edinburgh's postal town, so give the council area, not a locality.
  address: { '@type': 'PostalAddress', streetAddress: x.address, postalCode: x.postcode, addressRegion: 'City of Edinburgh', addressCountry: 'GB' },
  geo: { '@type': 'GeoCoordinates', latitude: x.lat, longitude: x.lng },
});

const mapUrl = (x: Venue) => `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`;

/** Where the venue is and its official page. Sits above the filters; the results below are swapped by app.js. */
const venueCard = (x: Venue): Raw => html`<a class="backlink" href="/venues">← All venues</a>
<section class="venue-card" aria-label="About this venue">
  <div><p class="venue-card__name">${x.name}</p><address>${x.address}, ${x.postcode}</address></div>
  <div class="venue-card__links">
    <a class="chip" href="${mapUrl(x)}" target="_blank" rel="noopener">${raw(icons.pin)}Map</a>
    <a class="chip" href="${x.url}" target="_blank" rel="noopener">Official page${raw(icons.external)}</a>
  </div>
</section>`;

/** The one filter page. `venue` (from /venues/{slug}) adds where it is and its structured data. */
export function homePage(p: { view: View; days: DayData[]; now: Date; path: string; noindex: boolean; venue?: Venue }): string {
  const h = heading(p.view, p.now);
  const all = !p.view.what.length && !p.view.kids;
  // The bare front page is what people share: describe the whole site, not its default Swim filter.
  const front = p.path === '/' && !p.venue && !viewQuery(p.view, p.now);
  return layout({
    title: front
      ? "What's on in Edinburgh today: swimming, classes, gym, climbing, skiing and golf | elfe"
      : `${h}${p.view.venues.length ? '' : ' in Edinburgh'}: ${all ? 'swims, classes and gym' : 'times and spaces'} | elfe`,
    description: front
      ? "Today's swims, fitness classes, gym sessions, climbing walls, the Hillend ski slope and golf around Edinburgh, with live spaces where they're published and a link to book."
      : `${h}${p.venue ? ` (${p.venue.address}, ${p.venue.postcode})` : ''}: sessions with spaces where they're published, and a link to book.`,
    path: p.path,
    jsonLd: p.venue ? [venueJsonLd(p.venue)] : p.path === '/' ? [websiteJsonLd()] : [],
    noindex: p.noindex,
    status: freshness(p.days, p.now),
    body: html`${p.venue ? venueCard(p.venue) : ''}
${filters(p.view, p.now)}
<p class="visually-hidden" aria-live="polite" data-announce></p>
${resultsArea(p)}`,
  });
}

const venueGroup = (title: string, list: Venue[]): Raw => html`<section class="venue-group">
<h2>${title}</h2>
<ul class="venue-list">${list.map((x) => html`<li><a href="/venues/${x.slug}"><span class="venue-list__name">${x.name}</span><small>${x.address}, ${x.postcode}</small></a></li>`)}</ul>
</section>`;

export function venuesIndexPage(): string {
  return layout({
    title: 'Edinburgh venues: pools, gyms, sports centres, climbing walls, the ski slope and golf courses | elfe',
    description: `All ${venues.length} venues with addresses, and what's on at each this week.`,
    path: '/venues',
    jsonLd: [],
    body: html`<h1 class="page-title">Venues</h1>
<p class="lede">${venues.length} places to get wet, sweaty or lost in a bunker. Pick one to see its week.</p>
${venueGroup('Pools, gyms and sports centres', venues.filter((x) => !x.golf && !x.provider))}
${venueGroup('Climbing walls and the ski slope', venues.filter((x) => x.provider))}
${venueGroup('Golf courses', venues.filter((x) => x.golf))}`,
  });
}

export function aboutPage(): string {
  return layout({
    title: 'About elfe: where the times come from | elfe',
    description: "What elfe is, where its times come from, how fresh they are, and what it doesn't do.",
    path: '/about',
    jsonLd: [],
    body: html`<article class="prose">
<h1 class="page-title">About elfe</h1>
<p class="lede">Edinburgh's timetables, minus the suffering. One job: what's on today, tomorrow or at the weekend, fast, on a phone. Then off you go to book.</p>
<h2>Where the times come from</h2>
<p>Pools, gyms, classes and golf come from Edinburgh Leisure's public timetable, the same one their own website shows. elfe only asks when someone's looking, and keeps each answer for about 10 minutes, so what you see is at most about 10 minutes old. Spaces go fast at 6pm; their booking site has the final word.</p>
<p>The Hillend ski slope's coaster, tubing and coaching come from Midlothian Council's booking system the same way, and its ski and snowboard courses once a day. The Climbing Hangar's sessions are read from its website once a day; it doesn't publish spaces, so check with them. For Alien Rock, Alien Bloc, Eden Rock, EICA Ratho's climbing and Hillend's open practice, elfe shows the opening hours from their own pages, with the date they were last checked.</p>
<h2>Booking</h2>
<p>You can't book here. <em>Book</em> takes you to the venue's own booking page, where your account lives. elfe never sees your login, your card or your name.</p>
<h2>Privacy</h2>
<ul>
<li>No cookies and no accounts. Your light or dark choice and any filters you save are remembered on your device only.</li>
<li><em>Near me</em> works out distances on your phone. Your location never leaves it.</li>
<li>Anonymous click counts: a daily total per button (say, how many people tapped Book on Aqua Fit). Nothing about who tapped it.</li>
<li>Page views come from Cloudflare Web Analytics, which uses no cookies and doesn't track individuals.</li>
</ul>
<h2>Who runs it</h2>
<p>Someone who likes their pools and wanted the times quicker. elfe is independent and not connected to Edinburgh Leisure, Midlothian Council, The Climbing Hangar, Alien Rock or Eden Rock.</p>
<p><a class="chip" href="/">See what's on today →</a></p>
</article>`,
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
