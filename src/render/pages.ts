import { selectSlots } from '../filter';
import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { formatDay, londonMinutes, weekDays, windowDates } from '../time';
import { areaOf, BUS, byArea, GOLF_IDS, MAIN_VENUES, venues } from '../venues';
import { ACTIVITIES, CHIP_ICON, CHIP_LABEL, NOUN, type What } from '../activities';
import { HOURS as OPENING, hoursOn, parseRanges, type Hours } from '../providers/hours';
import { fetchPlan, matchSlot, viewPath, viewQuery, WHATS, type View } from '../view';
import type { DayData, Venue } from '../types';
import { websiteJsonLd } from '../seo';
import { layout, SITE } from './layout';
import { daySection, EVENING, freshness, NOON, quickFilter, staleBanner } from './list';
import { exhibitionRow, onThatDay, openRow } from './open';
import { TEAMS } from '../providers/teams';
import { activitiesAt, onlyFor } from '../providers';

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

const atVenues = (v: View) => (v.venues.length === 1 ? ` at ${v.venues[0].name}` : v.venues.length ? ` at ${v.venues.length} venues` : '');

export function heading(v: View, now: Date): string {
  const noun = v.what.length ? v.what.map((w) => NOUN[w]).join(' & ') : v.kids ? 'Kids & family' : "What's on";
  const kids = v.kids && v.what.length ? ' for kids' : '';
  return `${noun}${kids} ${when(v, now)}${atVenues(v)}`;
}

/** What was asked for, found empty: "No team sports this weekend.", "No more swimming today at Warrender Swim Centre." */
export function emptyLine(v: View, now: Date): string {
  // the time window too, so an empty evening doesn't read as an empty day
  const preset = Object.entries(PRESETS).find(([, [f, t]]) => v.from === f && v.to === t)?.[0];
  const hours = preset ? ` in the ${preset}` : v.from !== null && v.to !== null ? ` between ${pad(v.from)} and ${pad(v.to)}`
    : v.from !== null ? ` after ${pad(v.from)}` : v.to !== null ? ` before ${pad(v.to)}` : '';
  const w = when(v, now), today = w === 'today' && !hours;
  const noun = v.what.length ? v.what.map((x) => NOUN[x].toLowerCase()).join(' & ') + (v.kids ? ' for kids' : '') : v.kids ? 'kids & family sessions' : '';
  const span = /^on \d+ days$/.test(w) ? 'on the days you picked' : w;
  if (!noun) return `Nothing ${today ? 'more today' : span}${hours}${atVenues(v)}.`;
  return `No ${today ? 'more ' : ''}${noun} ${span}${hours}${atVenues(v)}.`;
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

/** Type-to-find box above a venue list; forgives typos. Hidden until app.js wires it up. Shared with the lessons page. */
export const venueFind = (): Raw => html`<div class="venue-find" data-venue-find hidden>
  <label class="visually-hidden" for="vf">Find a venue</label>
  ${raw(icons.search)}
  <input id="vf" type="search" placeholder="Find a venue…" autocomplete="off" spellcheck="false" enterkeyhint="done">
  <p class="venue-find__status" aria-live="polite"></p>
</div>`;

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
    ${venueFind()}
    <div class="venue-options">${byArea(venues, (x) => x.slug).map(([area, xs]) => html`<p class="venue-area">${area}</p>${xs.map((x) => html`<label><input type="checkbox" name="venue" value="${x.slug}" data-lat="${x.lat}" data-lng="${x.lng}"${onlyFor(x) ? html` data-only="${activitiesAt(x).join()}"` : ''}${on(v.venues.some((y) => y.postId === x.postId))}><span>${x.name}</span></label>`)}`)}</div>
  </div>
</details>`] })}
</form>`;
}

// Every venue this view needs failed and nothing was cached: no point listing 17 names.
function allDown(v: View, days: DayData[]): boolean {
  const plan = fetchPlan(v);
  const ids = [...(plan.main ? MAIN_VENUES.map((x) => x.postId) : []), ...(plan.golf ? GOLF_IDS : []), ...plan.ids];
  return days.length > 0 && ids.length > 0 && days.every((d) => !d.slots.length && ids.every((id) => d.staleVenues.includes(id)));
}

function downState(v: View): Raw {
  const official = v.venues.length === 1 ? v.venues[0].url : 'https://www.edinburghleisure.co.uk/venues/';
  return html`<div class="empty empty--down" role="status"><p>Edinburgh Leisure's timetable isn't answering. Probably in the sauna.</p><p><a class="chip" href="${official}">Try the official timetable →</a> or check back in a minute.</p></div>`;
}

function emptyState(v: View, now: Date): Raw {
  const week = weekDays(now);
  if (same(v.days, [week[0].date])) {
    return html`<div class="empty"><p>${emptyLine(v, now)}</p><a class="chip" href="${href({ ...v, days: [week[1].date] }, now)}">See tomorrow →</a></div>`;
  }
  return html`<div class="empty"><p>${emptyLine(v, now)}</p><p>Try another day, a wider time, or <a href="/today">everything today</a>.</p></div>`;
}

/**
 * Heading, summary and the day sections. `days` are the first N of view.days (what the server fetched);
 * the rest render as placeholders the browser fills from /_frag/day/{date}. Swapped whole by app.js.
 */
export function resultsArea(p: { view: View; days: DayData[]; now: Date }): Raw {
  const { view: v, now } = p;
  const q = viewQuery(v, now);
  const shown = p.days.map((d) => ({ date: d.date, slots: selectSlots(d.slots, { now }).filter((s) => matchSlot(s, v)), open: onThatDay(openRow(d.date, v, now), exhibitionRow(d.exhibitions, v)) }));
  const pending = v.days.slice(p.days.length);
  const total = shown.reduce((n, d) => n + d.slots.length, 0);
  const many = v.days.length > 1;
  const down = allDown(v, p.days);
  const labels = new Map(weekDays(now).map((d) => [d.date, d.label]));
  const dates = v.days.length === 1 ? formatDay(v.days[0]) : v.days.map((d) => labels.get(d)).join(', ');
  return html`<div id="results-area">
<div class="results-head">
  <h1 class="page-title">${heading(v, now)}</h1>
  <div class="summary-row"><p class="summary"><span>${dates}</span> · ${v.what.join() === 'exhibition' ? '' /* never sessions */ : html`<span data-count>${pending.length ? '…' : total}</span> ${total === 1 && !pending.length ? 'session' : 'sessions'} · `}${tags(v)}</p>${q ? html`<a class="link-details" href="/" data-clear>Clear filters</a>` : ''}</div>
  ${v.what.includes('swim') || v.kids ? html`<a class="lessons-link" href="/lessons">Looking for swimming lessons? →</a>` : ''}
</div>
${down ? '' : staleBanner(p.days)}
<div id="results" data-query="${q}" data-path="${viewPath(v, now)}" data-empty="${emptyLine(v, now)}" data-time-label="${timeLabel(v)}" data-venue-label="${venueLabel(v)}" data-updated="${freshness(p.days, now)}">
${shown.filter((d) => d.slots.length || d.open).map((d) => daySection(d.date, d.slots, many, v.what.length ? v.what : [...WHATS], d.open))}
${pending.map((date) => html`<section class="day day--pending" data-date="${date}" data-src="/_frag/day/${date}${q ? `?${q}` : ''}">
<h2>${formatDay(date)}</h2><div class="skeleton"></div><div class="skeleton"></div>
<noscript><p><a href="${href({ ...v, days: [date] }, now)}">Show ${formatDay(date)}</a></p></noscript>
</section>`)}
${down ? downState(v) : !total && !pending.length && !shown.some((d) => d.open) ? emptyState(v, now) : ''}
</div>
</div>`;
}

/** schema.org place for a venue page: golf courses, theatres, cinemas and museums as what they are, the rest as SportsActivityLocation. */
export const venueJsonLd = (x: Venue): object => ({
  '@context': 'https://schema.org',
  '@type': ({ golf: 'GolfCourse', theatre: 'PerformingArtsTheater', film: 'MovieTheater', event: 'Museum' } as Partial<Record<What, string>>)[onlyFor(x) ?? 'swim'] ?? 'SportsActivityLocation',
  name: x.name,
  url: `${SITE}/venues/${x.slug}`,
  sameAs: x.url,
  // Some venues (Ratho, Kirkliston, Queensferry, Currie) aren't in Edinburgh's postal town, so give the council area, not a locality.
  address: { '@type': 'PostalAddress', streetAddress: x.address, postalCode: x.postcode, addressRegion: 'City of Edinburgh', addressCountry: 'GB' },
  geo: { '@type': 'GeoCoordinates', latitude: x.lat, longitude: x.lng },
});

const mapUrl = (x: Venue) => `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`;

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
// What one Session of each Activity is called, one and many: "1 swim", "20 fitness classes".
const COUNTED: Record<What, [string, string]> = {
  swim: ['swim', 'swims'], gym: ['gym session', 'gym sessions'], fitness: ['fitness class', 'fitness classes'], team: ['team session', 'team sessions'],
  climb: ['climbing session', 'climbing sessions'], snow: ['snowsports session', 'snowsports sessions'], golf: ['tee time', 'tee times'],
  theatre: ['performance', 'performances'], film: ['film showing', 'film showings'], event: ['event', 'events'], exhibition: ['exhibition', 'exhibitions'],
};

/** "Mon–Fri 10:00–22:00, Sat–Sun 10:00–19:00": a usual week (index 0 = Sunday), equal neighbouring days joined. */
export function weekHours(week: string[]): string {
  const days = [1, 2, 3, 4, 5, 6, 0].map((i) => ranges(parseRanges(week[i])) || 'closed');
  const out: string[] = [];
  for (let i = 0; i < 7; ) {
    let j = i;
    while (j + 1 < 7 && days[j + 1] === days[i]) j++;
    out.push(`${DAY_NAMES[i]}${j > i ? `–${DAY_NAMES[j]}` : ''} ${days[i]}`);
    i = j + 1;
  }
  return out.join(', ');
}
const DAY = 24 * 60;
const hm = (m: number) => (m >= DAY ? 'midnight' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const ranges = (r: [number, number][]) => r.map(([o, c]) => `${hm(o)}–${hm(c)}`).join(', ');

/** "closed Fri 25 Dec; Thu 24 Dec 10:00–19:00": the days in `dates` whose hours aren't the usual ones. */
export function unusualDays(h: Hours, dates: string[]): string {
  return dates
    .filter((d) => h.except && d in h.except)
    .map((d) => { const r = hoursOn(h, d); return r.length ? `${formatDay(d)} ${ranges(r)}` : `closed ${formatDay(d)}`; })
    .join('; ');
}

/** "48 swims, 20 fitness classes and 6 gym sessions": this venue's Sessions in `days`, per Activity. Closures don't count. */
export function onAtVenue(x: Venue, days: DayData[]): { text: string; first: string; last: string } | null {
  const slots = days.flatMap((d) => d.slots).filter((s) => s.venueId === x.postId && !s.closed);
  const parts = ACTIVITIES.map((a) => [a.id, slots.filter((s) => s.cats.includes(a.category)).length] as const).filter(([, n]) => n);
  if (!parts.length) return null;
  const first = slots.reduce((m, s) => Math.min(m, londonMinutes(s.start)), DAY);
  // An end at or before its start is midnight or later: count it as the end of the day, not 00:xx.
  // No end published (some theatre): its start is all we know.
  const last = slots.reduce((m, s) => Math.max(m, !s.end ? londonMinutes(s.start) : londonMinutes(s.end) > londonMinutes(s.start) ? londonMinutes(s.end) : DAY), 0);
  return { text: list(parts.map(([id, n]) => `${n} ${COUNTED[id][n === 1 ? 0 : 1]}`)), first: hm(first), last: hm(last) };
}

/** A few lines of the venue's own: area, what's on, buses, usual hours. Gives each venue page text no other page has. */
function venueFacts(x: Venue, days: DayData[], now: Date): Raw {
  const area = areaOf(x.slug);
  const on = onAtVenue(x, days);
  const span = days.length === 7 ? 'This week' : days.length === 1 ? formatDay(days[0].date) : `Next ${days.length} days`;
  const bus = BUS[x.slug] ?? []; // missing = no Lothian stop nearby (src/venues.ts)
  const hours = OPENING.filter((h) => h.slug === x.slug);
  return html`<dl class="venue-facts">
  ${area ? html`<div><dt>Area</dt><dd>${area}</dd></div>` : ''}
  ${on ? html`<div><dt>${span}</dt><dd>${on.text}, between ${on.first} and ${on.last}</dd></div>` : ''}
  <div><dt>Buses</dt><dd>${bus.length ? list(bus.map((r) => (r === 'Tram' ? 'the tram' : r))) : 'No Lothian bus stops within a short walk'}</dd></div>
  ${hours.map((h) => {
    const odd = unusualDays(h, weekDays(now).map((d) => d.date)); // the venue's week, whatever days the page renders
    return html`<div><dt>${h.label ?? 'Open'}</dt><dd>${weekHours(h.week)}${odd ? html`, but ${odd}` : ''} <small>(usual hours, checked ${formatDay(h.checked)})</small></dd></div>`;
  })}
</dl>`;
}

/** Where the venue is, a few facts and its official page. Sits above the filters; the results below are swapped by app.js. */
const venueCard = (x: Venue, days: DayData[], now: Date): Raw => html`<a class="backlink" href="/venues">← All venues</a>
<section class="venue-card" aria-label="About this venue">
  <div><p class="venue-card__name">${x.name}</p><address>${x.address}, ${x.postcode}</address></div>
  <div class="venue-card__links">
    <a class="chip" href="${mapUrl(x)}" target="_blank" rel="noopener">${raw(icons.pin)}Map</a>
    <a class="chip" href="${x.url}" target="_blank" rel="noopener">Official page${raw(icons.external)}</a>
  </div>
  ${venueFacts(x, days, now)}
</section>`;

/** What a venue page's title says it lists: the chip's activity, or what that kind of venue has. */
const venueWhat = (v: View, x: Venue): string =>
  v.kids ? "kids' sessions" : v.what.length === 1 ? NOUN[v.what[0]].toLowerCase() : x.provider ? "what's on" : 'swims, classes and gym';

/** The one filter page. `venue` (from /venues/{slug}) adds where it is and its structured data. */
export function homePage(p: { view: View; days: DayData[]; now: Date; path: string; noindex: boolean; venue?: Venue }): string {
  const h = heading(p.view, p.now);
  const all = !p.view.what.length && !p.view.kids;
  // The bare front page is what people share: describe the whole site, not its default Swim filter.
  const front = p.path === '/' && !p.venue && !viewQuery(p.view, p.now);
  return layout({
    title: front
      ? "What's on in Edinburgh today: swimming, classes, gym, climbing, golf, theatre and film | elfe"
      : p.venue
      ? `${p.venue.name} timetable: ${venueWhat(p.view, p.venue)} this week | elfe` // people search "<venue> timetable"
      : `${h}${p.view.venues.length ? '' : ' in Edinburgh'}: ${all ? 'swims, classes and gym' : 'times and spaces'} | elfe`,
    description: front
      ? "Today's swims, fitness classes, gym sessions, climbing walls, the Hillend ski slope, golf, theatre and films around Edinburgh, with live spaces where they're published and a link to book."
      : `${h}${p.venue ? ` (${p.venue.address}, ${p.venue.postcode})` : ''}: sessions with spaces where they're published, and a link to book.`,
    path: p.path,
    jsonLd: p.venue ? [venueJsonLd(p.venue)] : p.path === '/' ? [websiteJsonLd()] : [],
    noindex: p.noindex,
    status: freshness(p.days, p.now),
    body: html`${p.venue ? venueCard(p.venue, p.days, p.now) : ''}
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
    title: 'Edinburgh venues: pools, gyms, sports centres, climbing walls, the ski slope, golf courses, theatres, cinemas and museums | elfe',
    description: `All ${venues.length} venues with addresses, and what's on at each this week.`,
    path: '/venues',
    jsonLd: [],
    body: html`<h1 class="page-title">Venues</h1>
<p class="lede">${venues.length} places to get wet, sweaty or lost in a bunker. Pick one to see its week.</p>
${venueGroup('Pools, gyms and sports centres', venues.filter((x) => !x.golf && (!x.provider || x.provider === 'Edinburgh Leisure')))}
${venueGroup('Climbing, skiing and other sports', venues.filter((x) => x.provider && x.provider !== 'Edinburgh Leisure' && !onlyFor(x)))}
${venueGroup('Theatres, cinemas and museums', venues.filter((x) => x.provider && onlyFor(x)))}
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
<p>From the venues themselves: their own timetables and booking systems. Pools, gyms, classes and golf are at most about 15 minutes old. Spaces go fast at 6pm; their booking site has the final word. <a href="/sources">Where each part comes from, and how fresh it is →</a></p>
<h2>Booking</h2>
<p>You can't book here. <em>Book</em> takes you to the venue's own booking page, where your account lives. elfe never sees your login, your card or your name.</p>
<h2>Privacy</h2>
<ul>
<li>No cookies and no accounts. Your light or dark choice and any filters you save are remembered on your device only.</li>
<li><em>Near me</em> works out distances on your phone. Your location never leaves it.</li>
<li>Anonymous click counts: a daily total per button (say, how many people tapped Book on Aqua Fit). Nothing about who tapped it.</li>
<li>Page views come from Cloudflare Web Analytics and Simple Analytics, which use no cookies and don't track individuals.</li>
</ul>
<h2>Who runs it</h2>
<p>Someone who likes their pools and wanted the times quicker. elfe is independent and not connected to Edinburgh Leisure, Midlothian Council, Oriam, The Climbing Hangar, Alien Rock, Eden Rock or the clubs, theatres, cinemas and museums it lists.</p>
<p><a class="chip" href="/">See what's on today →</a></p>
</article>`,
  });
}

/** The oldest date a hand-kept team session was checked, as "20 December 2026". */
const teamsChecked = () => new Date(TEAMS.map((t) => t.checked).sort()[0] + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// One source, in plain words: what you see on elfe, who it comes from, how fresh it is.
const source = (what: string, from: string, fresh: string) =>
  html`<li class="source"><h3 class="source__what">${what}</h3><p><span class="source__k">From</span><span>${from}</span></p><p><span class="source__k">How fresh</span><span>${fresh}</span></p></li>`;

export function sourcesPage(): string {
  return layout({
    title: 'Where elfe gets its times, and how fresh they are | elfe',
    description: 'Every timetable on elfe comes from the venue itself. What comes from where, and how often it is checked.',
    path: '/sources',
    jsonLd: [],
    body: html`<article class="prose">
<h1 class="page-title">Where our times come from</h1>
<p class="lede">elfe doesn't make up any times. Everything comes from the venues' own websites and booking systems. Here's where each part comes from, and how often we check it.</p>

<h2>Checked when you look</h2>
<p>These come straight from the venue when someone opens elfe. We keep a copy for a few minutes so we don't overload their websites.</p>
<ul class="sources">
${source('Pools, gyms, fitness classes and golf', "Edinburgh Leisure's online timetable, the same one their own website shows, with the spaces from their booking site.", 'At most 15 minutes old, spaces included.')}
${source('Lessons and coaching', "Edinburgh Leisure's booking system for lessons (swimming, gymnastics, tennis and more).", 'At most 10 minutes old.')}
${source('AquaDash at the Royal Commonwealth Pool', "Edinburgh Leisure's online booking page for AquaDash, as it isn't in their timetable.", 'At most 15 minutes old, spaces included.')}
${source('Hillend ski slope sessions', "Midlothian Council's booking system for the Midlothian Snowsports Centre: the coaster, tubing and coaching.", 'At most 15 minutes old, spaces included.')}
${source('Classes at Oriam', "Oriam's booking system (Heriot-Watt University, Riccarton): fitness classes, walking football, pickleball, and tennis and squash coaching. Not court or pitch hire.", 'At most 15 minutes old, spaces included.')}
</ul>
<p>If a venue's website doesn't answer, we show the last copy we have and say so (“Couldn't reach …”). We try again a minute later.</p>

<h2>Checked once a day</h2>
<p>These change slowly, so we check them early every morning.</p>
<ul class="sources">
${source('Ski and snowboard courses at Hillend', "Midlothian Council's booking system.", 'Up to a day old.')}
${source("The Climbing Hangar's sessions", "The Climbing Hangar's own website. They don't publish spaces, so these say “Check with venue”.", 'Up to a day old.')}
${source('Alien Rock and Alien Bloc events', 'Their online booking page, for events like the bouldering league. Spaces may have changed since, so these say “Check with venue”.', 'Up to a day old.')}
${source('EICA Ratho climbing sessions', "Edinburgh Leisure's online booking pages for EICA Ratho: Start Up courses, Cragsters, RockTots, Clip 'n Climb, tasters, refreshers and personal coaching. Spaces may have changed since, so these say “Check with venue”. The Monday social night and Friday Quiet Climbing are typed in by hand from their website.", 'Up to a day old.')}
${source('Craiglockhart golf simulator and pickleball courses', "Edinburgh Leisure's online booking pages for Craiglockhart Leisure & Tennis Centre. Simulator hours already booked that morning are left out. Spaces may have changed since, so check when you book.", 'Up to a day old.')}
${source('Theatre performances', "The websites or ticket pages of Capital Theatres (the Festival, King's and Studio), Traverse Theatre, Royal Lyceum Theatre, Church Hill Theatre and Bedlam Theatre: times, and prices, running times and age guides where they give them. “Sold out” and “Few left” are as their page said that morning; where it didn't say, it's “Check with venue”.", 'Up to a day old. Returns do come up, so check their page.')}
${source('Films at the Filmhouse, Dominion Cinema and Scotsman Picturehouse', "Each cinema's own website: showings, age ratings, running times and which are sold out. End times include adverts and trailers.", 'Up to a day old. Cinemas often publish only a few days ahead.')}
${source('Museum and gallery events and exhibitions', "Each one's own website: National Museums Scotland, the National Library of Scotland, the City of Edinburgh museums (City Art Centre, Museum of Edinburgh and Lauriston Castle), Dynamic Earth, Dovecot Studios and Fruitmarket. Events that list no dates or times, or are for members only, are left out.", 'Up to a day old.')}
</ul>
<p>If one of these hasn't updated for two days, its sessions say they may be out of date.</p>

<h2>Checked once a week</h2>
<ul class="sources">
${source("Eden Rock's classes", "Eden Rock's own booking website. A person looks over each change before it goes live.", 'Up to a week old. Book on their site to see if a class is on.')}
${source('The list of Edinburgh Leisure venues', "Edinburgh Leisure's website: names, addresses and where they are.", 'Up to a week old, looked over by a person.')}
</ul>

<h2>Typed in by hand</h2>
<ul class="sources">
${source('Opening hours of the climbing walls', 'Copied from each venue\'s own website: EICA Ratho, The Climbing Hangar, Alien Rock, Alien Bloc and Eden Rock, plus open practice at the Hillend ski slope.', 'The date we last checked is shown next to them. Holiday hours change at short notice: where a venue doesn\'t publish its Christmas hours, we assume it\'s closed on Christmas Day, Boxing Day and New Year\'s Day.')}
${source('Team sports: walking football, touch rugby and pick-up football', 'Copied from each organiser\'s own page: Heart of Midlothian FC, the Scottish Touch Association\'s Edinburgh page (Galaxy Scotland) and Footy Addicts. They don\'t publish spaces, so these say “Check with venue”.', `Last checked ${teamsChecked()}. Clubs change times between seasons, so check their page before you go.`)}
${source('Soft play', "Edinburgh Leisure's pages for Clambers, Tumbles and Scrambles: opening hours, and ASN Soft Play, a weekly session for children with additional support needs.", 'Last checked 1 January 2027.')}
${source('Bus routes near each venue', 'Kept by hand, and checked every month against bustimes.org, which uses public bus data.', 'Up to a month old.')}
${source('Lesson term dates', "Typed in each term from Edinburgh Leisure's term dates.", 'Updated once a term.')}
</ul>

<h2>Spaces and booking</h2>
<ul>
<li>Spaces are a snapshot. Popular sessions fill in minutes, so the venue's own booking page always has the final word.</li>
<li>“Check with venue” means the venue doesn't publish how many spaces are left, or its booking site didn't tell us.</li>
<li>You can't book on elfe. <em>Book</em> takes you to the venue's own site.</li>
<li>elfe is independent and isn't connected to any of these venues.</li>
</ul>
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
