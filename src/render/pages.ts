import { selectSlots } from '../filter';
import { html } from '../html';
import type { Chip, DayData, WindowName } from '../types';
import { layout } from './layout';
import { chips, dayGroups, empty, freshness, staleBanner, viewPath } from './list';

const WHAT: Record<Chip, string> = { swim: 'Swimming', fitness: 'Fitness classes', gym: 'Gym sessions', kids: 'Kids & family' };
const WHEN: Record<WindowName, string> = { today: 'today', tomorrow: 'tomorrow', weekend: 'this weekend' };

export function windowPage(p: { window: WindowName; chip?: Chip; days: DayData[]; now: Date }): string {
  const days = p.days.map((d) => ({ date: d.date, slots: selectSlots(d.slots, { chip: p.chip, now: p.now }) }));
  const total = days.reduce((n, d) => n + d.slots.length, 0);
  const heading = p.chip ? `${WHAT[p.chip]} ${WHEN[p.window]}` : `What's on ${WHEN[p.window]}`;
  const title = p.chip
    ? `${heading} in Edinburgh: times and spaces | elfe`
    : `${heading} in Edinburgh: swims, classes and gym | elfe`;
  const description = `${total} upcoming Edinburgh Leisure sessions ${WHEN[p.window]}${p.chip ? ` (${WHAT[p.chip].toLowerCase()})` : ''}, with live spaces and a link to book. Unofficial and fast.`;

  const body = html`${chips(p.window, p.chip)}
<h1 class="page-title">${heading}</h1>
${freshness(p.days, p.now)}
${staleBanner(p.days)}
${total ? dayGroups(days, p.window === 'weekend') : empty(p.window, p.chip)}`;

  return layout({ title, description, path: viewPath(p.window, p.chip), jsonLd: [], body });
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
