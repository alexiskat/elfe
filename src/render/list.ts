import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { formatDay, formatTime, londonMinutes } from '../time';
import { venueById } from '../venues';
import type { Chip, DayData, Slot, WindowName } from '../types';

export const CHIP_LABEL: Record<Chip, string> = { swim: 'Swim', fitness: 'Fitness', gym: 'Gym', kids: 'Kids' };
const CHIP_ICON: Record<Chip, Raw> = { swim: raw(icons.waves), fitness: raw(icons.activity), gym: raw(icons.dumbbell), kids: raw(icons.baby) };
const WINDOW_LABEL: Record<WindowName, string> = { today: 'Today', tomorrow: 'Tomorrow', weekend: 'Weekend' };

/** URL for a window × chip view. */
export function viewPath(w: WindowName, chip?: Chip): string {
  if (!chip) return w === 'today' ? '/' : `/${w}`;
  return `/${w}/${chip}`;
}

export function spacesLabel(s: Slot): Raw {
  if (s.spaces === null) return html`<p class="spaces spaces--drop">Drop in</p>`;
  if (s.spaces === 0) return html`<p class="spaces spaces--full">Full</p>`;
  return html`<p class="spaces spaces--ok">${s.spaces} ${s.spaces === 1 ? 'space' : 'spaces'} left</p>`;
}

export function card(s: Slot): Raw {
  const v = venueById(s.venueId);
  const geo = v ? raw(` data-lat="${v.lat}" data-lng="${v.lng}"`) : '';
  const venue = v ? html`<a href="/venues/${v.slug}">${v.name}</a>` : s.venueName;
  // data-* feed the browser-side filters and sorting (public/core.js)
  return html`<li class="card" data-venue="${s.venueId}"${geo} data-start="${s.start}" data-mins="${londonMinutes(s.start)}" data-cats="${s.cats.join(' ')}" data-title="${s.title}" data-venue-name="${v?.name ?? s.venueName}" data-room="${s.room}" data-spaces="${s.spaces ?? -1}">
  <div class="card__time"><time datetime="${s.start}">${formatTime(s.start)}</time><span class="until">–<time datetime="${s.end}">${formatTime(s.end)}</time></span></div>
  <div class="card__body">
    <h3 class="card__title">${s.title}</h3>
    <p class="card__meta"><span class="card__venue">${venue}<span class="dist"></span></span>${s.room ? html`<span class="sep"> · </span>` : ''}<span class="card__room">${s.room}</span></p>
    ${spacesLabel(s)}
  </div>
  <div class="card__actions">
    ${s.book ? html`<a class="btn-book" href="${s.book}" target="_blank" rel="noopener">Book ${raw(icons.external)}</a>` : ''}
    <a class="link-details" href="${s.details}" target="_blank" rel="noopener">Details</a>
  </div>
</li>`;
}

// Column headings for the computer (departure-board) view; hidden on phones.
// Plain text until app.js turns each data-sort span into a sort button.
const TABLE_HEAD = raw('<li class="cards__head"><span data-sort="time">Time</span><span data-sort="title">Activity</span><span data-sort="venue">Venue</span><span data-sort="room">Room</span><span data-sort="spaces">Spaces</span><span></span></li>');

/** One day's rows. Also served alone at /_frag/day/{date} for the /find page. */
export const daySection = (date: string, slots: Slot[], heading: boolean): Raw => html`<section class="day" data-date="${date}">
${heading ? html`<h2>${formatDay(date)}</h2>` : ''}
<ul class="cards">${TABLE_HEAD}${slots.map(card)}</ul>
</section>`;

export function dayGroups(days: { date: string; slots: Slot[] }[], headings: boolean): Raw {
  return html`${days.filter((d) => d.slots.length).map((d) => daySection(d.date, d.slots, headings))}`;
}

export function chips(w: WindowName | null, chip: Chip | undefined, moreHref: string): Raw {
  const cur = (on: boolean) => (on ? raw(' aria-current="page"') : '');
  return html`<nav class="toolbar" aria-label="Filters">
<ul class="chips" aria-label="When">${(['today', 'tomorrow', 'weekend'] as WindowName[]).map(
    (x) => html`<li><a class="chip" href="${viewPath(x, chip)}"${cur(x === w)}>${WINDOW_LABEL[x]}</a></li>`)}</ul>
<ul class="chips" aria-label="What">${(Object.keys(CHIP_LABEL) as Chip[]).map(
    (c) => html`<li><a class="chip" href="${viewPath(w ?? 'today', c)}"${cur(w !== null && c === chip)}>${CHIP_ICON[c]}${CHIP_LABEL[c]}</a></li>`)}<li><a class="chip" href="${viewPath(w ?? 'today')}"${cur(w !== null && !chip)}>All</a></li></ul>
<ul class="chips" aria-label="More"><li><a class="chip chip--more" href="${moreHref}"${cur(w === null)}>${raw(icons.sliders)}More filters</a></li></ul>
</nav>`;
}

const EMPTY: Record<WindowName, { text: string; next: WindowName; cta: string }> = {
  today: { text: "Nothing left today. Even the pool's gone home.", next: 'tomorrow', cta: 'See tomorrow' },
  tomorrow: { text: 'Nothing on tomorrow. Suspicious, but there it is.', next: 'weekend', cta: 'See the weekend' },
  weekend: { text: 'Nothing this weekend. Have a lie-in.', next: 'today', cta: 'Back to today' },
};
export function empty(w: WindowName, chip?: Chip): Raw {
  const e = EMPTY[w];
  return html`<div class="empty"><p>${e.text}</p><a class="chip" href="${viewPath(e.next, chip)}">${e.cta} →</a></div>`;
}

export function staleBanner(days: DayData[]): Raw {
  const ids = [...new Set(days.flatMap((d) => d.staleVenues))];
  if (!ids.length) return html``;
  const names = ids.map((id) => venueById(id)?.name ?? 'one venue');
  return html`<p class="banner" role="status">Couldn't reach ${names.join(', ')}, so ${names.length === 1 ? 'its' : 'their'} times may be out of date.</p>`;
}

export function freshness(days: DayData[], now: Date): Raw {
  if (!days.length) return html``;
  const oldest = Math.min(...days.map((d) => Date.parse(d.fetchedAt)));
  const mins = Math.max(0, Math.floor((now.getTime() - oldest) / 60000));
  return html`<p class="lede">${mins === 0 ? 'Updated just now' : `Updated ${mins} min ago`}</p>`;
}

/** Type-to-filter box above results. Hidden until app.js wires it up. */
export const quickFilter = (): Raw => html`<div class="quickfilter" hidden>
  <label class="visually-hidden" for="qf">Filter these results</label>
  <input id="qf" type="search" placeholder="Filter these results, e.g. aqua or leith" autocomplete="off" enterkeyhint="search">
  <p class="quickfilter__count" aria-live="polite"></p>
</div>`;
