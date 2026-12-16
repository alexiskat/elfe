import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { formatDay, formatTime } from '../time';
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
  return html`<li class="card" data-venue="${s.venueId}"${geo}>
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

// Column headings for the computer (departure-board) view; hidden on phones. Visual only: each card reads fine on its own.
const TABLE_HEAD = raw('<li class="cards__head" aria-hidden="true"><span>Time</span><span>Activity</span><span>Venue</span><span>Room</span><span>Spaces</span><span></span></li>');

export function dayGroups(days: { date: string; slots: Slot[] }[], headings: boolean): Raw {
  return html`${days.filter((d) => d.slots.length).map((d) => html`<section class="day">
${headings ? html`<h2>${formatDay(d.date)}</h2>` : ''}
<ul class="cards">${TABLE_HEAD}${d.slots.map(card)}</ul>
</section>`)}`;
}

export function chips(w: WindowName, chip?: Chip): Raw {
  const cur = (on: boolean) => (on ? raw(' aria-current="page"') : '');
  return html`<nav class="toolbar" aria-label="Filters">
<ul class="chips" aria-label="When">${(['today', 'tomorrow', 'weekend'] as WindowName[]).map(
    (x) => html`<li><a class="chip" href="${viewPath(x, chip)}"${cur(x === w)}>${WINDOW_LABEL[x]}</a></li>`)}</ul>
<ul class="chips" aria-label="What">${(Object.keys(CHIP_LABEL) as Chip[]).map(
    (c) => html`<li><a class="chip" href="${viewPath(w, c)}"${cur(c === chip)}>${CHIP_ICON[c]}${CHIP_LABEL[c]}</a></li>`)}<li><a class="chip" href="${viewPath(w)}"${cur(!chip)}>All</a></li></ul>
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
