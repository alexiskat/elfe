import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { CHIP_CATS, CHIP_ICON, CHIP_LABEL, type Chip } from '../activities';
import { calPath } from '../ics';
import { formatDay, formatTime, londonMinutes } from '../time';
import { BUS, GOLF_IDS, MAIN_VENUES, venueById } from '../venues';
import type { DayData, Slot } from '../types';


const LOW = 3; // "3 spaces left" or fewer shows as a warning badge

// Time of day, split where the Morning/Afternoon/Evening time presets split it (pages.ts). Rows are grouped under these.
export const NOON = 12, EVENING = 17;
export type Period = 'morning' | 'afternoon' | 'evening';
export const periodOf = (mins: number): Period => (mins >= EVENING * 60 ? 'evening' : mins >= NOON * 60 ? 'afternoon' : 'morning');
const PERIOD_LABEL: Record<Period, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** Rows in time order, with a divider before each time of day. app.js puts the dividers back after a re-sort. */
export function withPeriods<T>(items: T[], mins: (x: T) => number, row: (x: T) => Raw): Raw[] {
  const out: Raw[] = [];
  let last: Period | null = null;
  for (const x of items) {
    const p = periodOf(mins(x));
    if (p !== last) out.push(html`<li class="cards__period" data-period="${p}">${PERIOD_LABEL[p]}</li>`);
    last = p;
    out.push(row(x));
  }
  return out;
}

export function spacesLabel(s: Slot): Raw {
  if (s.closed) return html`<p class="spaces spaces--full">Closed</p>`;
  if (s.badge) return html`<p class="spaces spaces--${s.spaces === 0 ? 'full' : 'low'}">${s.badge}</p>`;
  if (s.ask) return html`<p class="spaces spaces--ask">Check with venue</p>`; // the provider doesn't publish spaces
  if (s.spaces === null) return html`<p class="spaces spaces--drop">Drop in</p>`;
  if (s.spaces === 0) return html`<p class="spaces spaces--full">Full</p>`;
  return html`<p class="spaces spaces--${s.spaces <= LOW ? 'low' : 'ok'}">${s.spaces} ${s.spaces === 1 ? 'space' : 'spaces'} left</p>`;
}

/** A venue's bus routes: the first 5, then "+N", which opens to the rest and becomes "−" to close (tap, click or keyboard). Nothing for a venue without any. */
export function busPills(slug: string | null | undefined): Raw | '' {
  const r = slug ? BUS[slug] : undefined;
  if (!r) return '';
  const pill = (n: string) => html`<b>${n}</b>`;
  const more = r.length > 5 ? html`<details class="bus__more"><summary><span class="bus__n"><span class="visually-hidden">Show </span>+${r.length - 5}<span class="visually-hidden"> more</span></span></summary>${r.slice(5).map(pill)}</details>` : '';
  return html`<span class="bus"><span class="visually-hidden">Buses </span>${r.slice(0, 5).map(pill)}${more}</span>`;
}

/** `kinds`: the types on screen; when there are several, each row names its own. */
export function card(s: Slot, kinds: Chip[] = []): Raw {
  const v = venueById(s.venueId);
  const geo = v ? raw(` data-lat="${v.lat}" data-lng="${v.lng}"`) : '';
  const venue = v ? html`<a href="/venues/${v.slug}">${v.name}</a>` : s.venueName;
  const venueName = v?.name ?? s.venueName; // the provider label is left out when the name already says it
  const kind = kinds.length > 1 ? kinds.filter((k) => s.cats.includes(CHIP_CATS[k])) : [];
  // data-* feed sorting and the text filter in the browser (public/core.js)
  return html`<li class="card" data-venue="${s.venueId}"${geo} data-start="${s.start}" data-title="${s.title}" data-venue-name="${v?.name ?? s.venueName}" data-room="${s.room}"${s.provider ? html` data-provider="${s.provider}"` : ''} data-spaces="${s.spaces ?? -1}" data-period="${periodOf(londonMinutes(s.start))}"${s.tag ? html` data-tag="${s.tag}"` : ''}${s.sub ? html` data-sub="${s.sub}"` : ''}${kind.length ? raw(` data-kind="${kind[0]}"`) : ''}>
  <div class="card__time"><time datetime="${s.start}">${formatTime(s.start)}</time>${s.end ? html`<span class="until">–<time datetime="${s.end}">${formatTime(s.end)}</time></span>` : ''}</div>
  <div class="card__body">
    <h3 class="card__title">${kind.map((k) => html`<span class="kind kind--${k}">${CHIP_ICON[k]}${CHIP_LABEL[k]}</span>`)}${s.title}${s.tag ? html` <span class="tag tag--restrict">${s.tag}</span>` : ''}${s.age ? html` <span class="tag"><span class="visually-hidden">Age rating </span>${s.age}</span>` : ''}${s.sub ? html` <span class="card__sub">${s.sub}</span>` : ''}</h3>
    <div class="card__meta"><span class="card__venue">${venue}<span class="dist"></span></span>${s.room ? html`<span class="sep"> · </span>` : ''}<span class="card__room">${s.room}</span>${s.provider && !venueName.includes(s.provider) ? html`<span class="card__provider">${s.provider}</span>` : ''}${busPills(v?.slug)}</div>
    ${spacesLabel(s)}
  </div>
  <div class="card__actions">
    ${s.book ? html`<a class="btn-book" href="${s.book}" target="_blank" rel="noopener">Book ${raw(icons.external)}</a>` : ''}
    <a class="btn-outline" href="${s.details}" target="_blank" rel="noopener">Details</a>
    ${s.closed || (s.ask && !s.cal) ? raw('<span class="btn-cal btn-cal--none" aria-hidden="true"></span>') /* no stable session id to look it up again */ : html`<a class="btn-cal" href="${calPath(s)}" aria-label="Add ${s.title} at ${formatTime(s.start)} to your calendar" title="Add to calendar">${raw(icons.calendar)}</a>`}
  </div>
</li>`;
}

// Column headings for the computer (departure-board) view; a "Sort" row on phones.
// Plain text until app.js turns each data-sort span into a sort button.
const TABLE_HEAD = raw('<li class="cards__head"><span data-sort="time">Time</span><span data-sort="title">Activity</span><span data-sort="venue">Venue &amp; room</span><span data-sort="spaces">Spaces</span><span class="cards__actions-head">Actions</span></li>');

/**
 * One day's rows. Also served alone at /_frag/day/{date}, for days the browser loads itself.
 * `open`: the venues to turn up at while open that day (render/open.ts), above the timed sessions.
 */
export const daySection = (date: string, slots: Slot[], heading: boolean, kinds: Chip[] = [], open: Raw | '' = '', notice: Raw | '' = ''): Raw => html`<section class="day" data-date="${date}">
${heading ? html`<h2>${formatDay(date)}</h2>` : html`<h2 class="visually-hidden">${formatDay(date)}</h2>`}
${notice}${open}${slots.length || !(open || notice) ? html`<ul class="cards">${TABLE_HEAD}${withPeriods(slots, (s) => londonMinutes(s.start), (s) => card(s, kinds))}</ul>` : ''}
</section>`;

export function staleBanner(days: DayData[]): Raw {
  let ids = [...new Set(days.flatMap((d) => d.staleVenues))];
  // every leisure venue or every golf course: one name, not a list of 17
  const groups: string[] = [];
  for (const [name, group] of [['Edinburgh Leisure', MAIN_VENUES.map((v) => v.postId)], ["Edinburgh Leisure's golf courses", GOLF_IDS]] as const) {
    if (!group.every((id) => ids.includes(id))) continue;
    groups.push(name);
    ids = ids.filter((id) => !group.includes(id));
  }
  const names = [...groups, ...ids.map((id) => venueById(id)?.name ?? 'one venue'), ...new Set(days.flatMap((d) => d.staleProviders ?? []))];
  if (!names.length) return html``;
  return html`<p class="banner" role="status">Couldn't reach ${names.join(', ')}, so ${names.length === 1 ? 'its' : 'their'} times may be out of date.</p>`;
}

/** "Updated 4 min ago", from the oldest data on the page; '' when nothing on it has an age (nothing loaded, or hand-kept). */
export function freshness(days: Pick<DayData, 'fetchedAt'>[], now: Date): string {
  const at = days.map((d) => d.fetchedAt).filter(Boolean).map((t) => Date.parse(t));
  if (!at.length) return '';
  const oldest = Math.min(...at);
  const mins = Math.max(0, Math.floor((now.getTime() - oldest) / 60000));
  if (mins >= 120) return `Updated ${Math.floor(mins / 60)} hours ago`;
  return mins === 0 ? 'Updated just now' : `Updated ${mins} min ago`;
}

/** Type-to-filter box above results. Hidden until app.js wires it up. */
export const quickFilter = (placeholder = 'Filter sessions, venues, activities…'): Raw => html`<div class="quickfilter" hidden>
  <label class="visually-hidden" for="qf">Filter these results</label>
  ${raw(icons.search)}
  <input id="qf" type="search" placeholder="${placeholder}" autocomplete="off" enterkeyhint="search">
  <p class="quickfilter__count" aria-live="polite"></p>
</div>`;
