// "Turn up while open": places with opening hours but no timetable (climbing walls, the ski slope's open practice, soft play),
// one line each above a day's sessions. Hours are never cards (GLOSSARY.md: Opening hours).
import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { HOURS, hoursOn, openDuring, type Ranges } from '../providers/hours';
import { formatDay, londonDate, londonMinutes } from '../time';
import { venueBySlug } from '../venues';
import type { View } from '../view';
import { CHIP_ICON, CHIP_LABEL, type Chip } from '../activities';

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const show = (r: Ranges) => r.map(([o, c]) => `${hm(o)}–${hm(c)}`).join(', ');
const DAY = 24 * 60;

/**
 * The row for one date (YYYY-MM-DD), or '' when the view asks for none of these activities or venues.
 * A venue closed that day, closed in the picked hours, or already shut today stays listed, dimmed, and says so in words.
 */
export function openRow(date: string, v: View, now: Date): Raw | '' {
  const list = HOURS.filter((h) => (!v.what.length || (v.what as Chip[]).includes(h.what)) && (!v.kids || h.what === 'kids') && (!v.venues.length || v.venues.some((x) => x.slug === h.slug)));
  if (!list.length) return '';
  const today = londonDate(now) === date;
  const nowMins = londonMinutes(now.toISOString());
  const from = (v.from ?? 0) * 60, to = (v.to ?? 24) * 60;
  const kinds = new Set(list.map((h) => h.what));
  const items = list.map((h) => {
    const venue = venueBySlug(h.slug)!;
    const r = hoursOn(h, date);
    const state = !r.length ? 'Closed' : !openDuring(r, from, to) ? 'Closed at that time' : today && !openDuring(r, nowMins, DAY) ? 'Closed now'
      : today && openDuring(r, nowMins, nowMins + 1) ? 'Open now' : '';
    const closed = state.startsWith('Closed');
    return html`<li class="open__item${closed ? ' open__item--closed' : ''}">
  ${kinds.size > 1 ? html`<span class="kind kind--${h.what}">${CHIP_ICON[h.what]}${CHIP_LABEL[h.what]}</span>` : ''}
  <span class="open__venue"><a href="/venues/${venue.slug}">${venue.name}</a>${h.label ? html` <span class="open__what">${h.label}</span>` : ''}</span>
  <span class="open__hours">${r.length ? show(r) : '–'}</span>
  ${state ? html`<span class="open__state">${state}</span>` : ''}
  <a class="open__site" href="${h.source}" target="_blank" rel="noopener" aria-label="Site: ${venue.name}'s own page">Site${raw(icons.external)}</a>
</li>`;
  });
  const checked = list.map((h) => h.checked).sort()[0];
  return html`<section class="open" aria-label="Open to turn up, ${formatDay(date)}">
<h3 class="open__title">Turn up while open</h3>
<ul class="open__list">${items}</ul>
<p class="open__note">Hours checked ${formatDay(checked).replace(/^\w+ /, '')}. Check the venue's site for holiday times.</p>
</section>`;
}
