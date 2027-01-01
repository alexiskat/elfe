import { it, expect, describe } from 'vitest';
import { aboutPage, emptyLine, homePage, venuesIndexPage, sourcesPage, weekHours, onAtVenue } from '../src/render/pages';
import { BUS, venueBySlug, venues } from '../src/venues';
import { parseView } from '../src/view';
import { html, raw } from '../src/html';
import { SAVED_BOOT_JS } from '../src/render/layout';
import { normaliseSlot } from '../src/normalise';
import fixture from './fixtures/date-rcp.json';
import type { DayData, Slot } from '../src/types';

const now = new Date('2026-12-16T00:05:00Z');
const all = fixture.slots.map((s: any) => normaliseSlot(s)).filter(Boolean) as Slot[];
const day = (slots: Slot[], extra: Partial<DayData> = {}): DayData =>
  ({ date: '2026-12-16', fetchedAt: '2026-12-16T00:01:00Z', slots, staleVenues: [], ...extra });
const base = all[0];
const mk = (o: Partial<Slot>): Slot => ({ ...base, ...o });
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe('html helper', () => {
  it('escapes interpolations and passes raw() through', () => {
    expect(String(html`<p>${'<b>&"'}</p>${raw('<i>ok</i>')}`)).toBe('<p>&lt;b&gt;&amp;&quot;</p><i>ok</i>');
  });
  it('joins arrays and drops null, undefined and false', () => {
    expect(String(html`${['a', html`<br>`]}${null}${undefined}${false}`)).toBe('a<br>');
  });
});

// Render a page the way the worker does: path + query → view → page.
const page = (path = '/', query = '', days: DayData[] = [day(all)], at = now) =>
  homePage({ view: parseView(path, new URLSearchParams(query), at)!, days, now: at, path, noindex: query !== '', venue: venueBySlug(path.split('/')[2] ?? '') });
const jsonLd = (p: string) => [...p.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

describe('cards', () => {
  const swimToday = page();
  it('lists the venue\'s first 5 bus routes after the room, then a +N that opens to the rest', () => {
    // Royal Commonwealth Pool: 15 routes
    expect(swimToday).toContain('<span class="bus"><span class="visually-hidden">Buses </span><b>2</b><b>3</b><b>5</b><b>7</b><b>8</b><details class="bus__more"><summary><span class="bus__n"><span class="visually-hidden">Show </span>+10<span class="visually-hidden"> more</span></span></summary><b>14</b><b>18</b><b>29</b><b>30</b><b>31</b><b>33</b><b>37</b><b>47</b><b>47B</b><b>49</b></details></span></div>');
  });
  it('groups the venue dropdown by area', () => {
    const opts = swimToday.slice(swimToday.indexOf('class="venue-options"'));
    expect(opts).toMatch(/^class="venue-options"><p class="venue-area">Leith &amp; North<\/p><label><input type="checkbox" name="venue" value="ainslie-park-leisure-centre"/);
    expect(opts.indexOf('Portobello &amp; East')).toBeLessThan(opts.indexOf('value="portobello-swim-centre"'));
  });
  it('server-renders every matching session, no script needed', () => {
    const pool = all.filter((s) => s.cats.includes('pool'));
    expect(count(swimToday, '<li class="card"')).toBe(pool.length);
    expect(swimToday.split('</main>')[0]).not.toContain('<script src');
  });
  it('cards carry time and venue data', () => {
    expect(swimToday).toMatch(/<time datetime="2026-12-16T\d\d:\d\d:00\.000Z">/);
    expect(swimToday).toMatch(/<li class="card" data-venue="3272" data-lat="55\.939\d*" data-lng="-3\.173\d*" data-start="[^"]+" data-title="[^"]+" data-venue-name="Royal Commonwealth Pool" data-room="[^"]*" data-spaces="-?\d+" data-period="(morning|afternoon|evening)">/);
  });
  it('the table has sortable columns and an Actions column', () => {
    const p = page('/today', '', [day([mk({ id: '1', room: 'Main Pool' })])]);
    expect(p).toContain('<li class="cards__head"><span data-sort="time">Time</span><span data-sort="title">Activity</span><span data-sort="venue">Venue &amp; room</span><span data-sort="spaces">Spaces</span><span class="cards__actions-head">Actions</span></li>');
    expect(p).toMatch(/<span class="card__venue"><a href="\/venues\/royal-commonwealth-pool">Royal Commonwealth Pool<\/a><span class="dist"><\/span><\/span><span class="sep"> · <\/span><span class="card__room">Main Pool<\/span>/);
  });
  it('a card without a room keeps an empty room column and no separator', () => {
    const p = page('/today', '', [day([mk({ id: '1', room: '' })])]);
    expect(p).toContain('<span class="card__room"></span>');
    expect(p).not.toContain('class="sep"');
  });
  it('an umbrella card shows its class under the title and carries it for the text filter', () => {
    const p = page('/today', '', [day([mk({ id: 'u', title: 'Social Sports', sub: 'Pickle<ball>' })])]);
    expect(p).toContain('Social Sports <span class="card__sub">Pickle&lt;ball&gt;</span></h3>');
    expect(p).toContain(' data-sub="Pickle&lt;ball&gt;"');
    expect(page('/today', '', [day([mk({ id: 'n' })])])).not.toContain('card__sub');
  });
  it('a tagged card shows a badge after the title and carries the tag for the text filter', () => {
    const p = page('/today', '', [day([mk({ id: 't', title: 'Swimming', tag: 'Women only' })])]);
    expect(p).toContain('Swimming <span class="tag tag--restrict">Women only</span></h3>');
    expect(p).toContain(' data-tag="Women only"');
    expect(page('/today', '', [day([mk({ id: 'n' })])])).not.toContain('data-tag=');
  });
  it('an unknown venue shows its name and no coordinates', () => {
    const p = page('/today', '', [day([mk({ id: 'u', venueId: 99999, venueName: 'Somewhere New' })])]);
    expect(p).toContain('Somewhere New');
    expect(p).toMatch(/<li class="card" data-venue="99999" data-start/);
  });
  it('shows spaces as badges: plenty, low (3 or fewer), full, drop in', () => {
    const p = page('/today', '', [day([
      mk({ id: '1', spaces: 12 }), mk({ id: '2', spaces: 3 }), mk({ id: '5', spaces: 1 }), mk({ id: '3', spaces: 0, book: undefined }), mk({ id: '4', spaces: null }),
    ])]);
    expect(p).toContain('<p class="spaces spaces--ok">12 spaces left</p>');
    expect(p).toContain('<p class="spaces spaces--low">3 spaces left</p>');
    expect(p).toContain('<p class="spaces spaces--low">1 space left</p>');
    expect(p).toContain('<p class="spaces spaces--full">Full</p>');
    expect(p).toContain('<p class="spaces spaces--drop">Drop in</p>');
  });
  it('a closure shows Closed, no Book or calendar button, and sorts as no spaces', () => {
    const p = page('/today', '', [day([mk({ id: 'c', title: 'Closure - Holiday', closed: true, spaces: 0, capacity: null, book: undefined })])]).split('id="results"')[1];
    expect(p).toContain('<p class="spaces spaces--full">Closed</p>');
    expect(p).toContain('data-spaces="0"');
    expect(p).not.toContain('<a class="btn-cal"');
    expect(p).toContain('<span class="btn-cal btn-cal--none" aria-hidden="true"></span>'); // keeps Details in line with other rows
    expect(p).not.toContain('class="btn-book"');
    expect(p).toContain('class="btn-outline"'); // Details: the venue page, where they explain the closure
  });
  it('every card can be added to a calendar', () => {
    const p = page('/today', '', [day([mk({ id: '77', title: 'Aqua Fit' })])]);
    expect(p).toMatch(/<a class="btn-cal" href="\/cal\/2026-12-16\/3272\/77\.ics" aria-label="Add Aqua Fit at \d\d:\d\d to your calendar" title="Add to calendar"><svg/);
  });
  it('actions: Book only when there is a booking link; an outlined Details and a calendar button always', () => {
    const p = page('/today', '', [day([mk({ id: '1', book: 'https://book.example/x', details: 'https://d.example/1' }), mk({ id: '2', book: undefined })])]).split('id="results"')[1];
    expect(count(p, 'class="btn-book" href="https://book.example/x" target="_blank" rel="noopener">Book <svg')).toBe(1);
    expect(count(p, 'class="btn-book"')).toBe(1);
    expect(p).toContain('<a class="btn-outline" href="https://d.example/1" target="_blank" rel="noopener">Details</a>');
    expect(count(p, 'class="btn-outline"')).toBe(2);
    expect(count(p, 'class="btn-cal"')).toBe(2);
  });
  it('rows sit under Morning / Afternoon / Evening dividers, split where the time presets split', () => {
    const at = (id: string, hhmm: string) => mk({ id, title: id, start: `2026-12-16T${hhmm}:00.000Z` }); // December: London = UTC
    const p = page('/today', '', [day([at('a', '09:00'), at('b', '11:59'), at('c', '12:00'), at('d', '16:59'), at('e', '17:00')])], new Date('2026-12-16T00:05:00Z'));
    expect(count(p, 'class="cards__period"')).toBe(3);
    const order = ['Morning</li>', 'data-id-a', 'Afternoon</li>', 'Evening</li>'].map((x) => p.replace(/data-title="([a-e])"/g, 'data-id-$1').indexOf(x));
    expect(order.every((x, i) => x > -1 && (i === 0 || x > order[i - 1]))).toBe(true);
    expect(count(p, 'data-period="morning"')).toBe(3); // the divider and two rows (09:00, 11:59)
    expect(count(p, 'data-period="afternoon"')).toBe(3); // 12:00, 16:59
    expect(count(p, 'data-period="evening"')).toBe(2); // 17:00
    expect(count(page('/today', '', [day([at('x', '18:00')])], new Date('2026-12-16T00:05:00Z')), 'class="cards__period"')).toBe(1); // only times of day that have rows
  });
  it('escapes session text', () => {
    const p = page('/today', '', [day([mk({ title: '<script>x</script>' })])]);
    expect(p).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(p).not.toContain('<script>x</script>');
  });
});

describe('filters', () => {
  const home = page();
  it('a plain GET form to /, with empty hidden fields so "nothing ticked" survives a no-JS submit', () => {
    expect(home).toContain('<form class="filters" action="/" method="get" data-filters>');
    expect(home).toContain('<input type="hidden" name="days" value="">');
    expect(home).toContain('<input type="hidden" name="what" value="">');
    expect(home).toContain('<noscript><button class="btn-book" type="submit">Show sessions</button></noscript>');
  });
  it('seven day pills, today ticked, Sat and Sun marked for the Weekend shortcut', () => {
    expect(count(home, 'type="checkbox" name="days"')).toBe(7);
    expect(home).toMatch(/<input type="checkbox" name="days" value="wed" checked><span>Today<span class="chip__date"> \(Wed 16\)<\/span><\/span>/);
    expect(home).toMatch(/<input type="checkbox" name="days" value="sat" data-weekend><span>Sat 19<\/span>/);
    expect(home).toMatch(/<input type="checkbox" name="days" value="sun" data-weekend><span>Sun 20<\/span>/);
    expect(home).toContain('<a class="chip chip--shortcut" href="/?days=sat,sun" data-weekend-link>Weekend</a>');
  });
  it('activity pills: Swim/Fitness/Gym any-of, Kids narrows, no All', () => {
    expect(home).toMatch(/<input type="checkbox" name="what" value="swim" checked>/);
    expect(home).toMatch(/<input type="checkbox" name="what" value="gym">/);
    expect(home).toMatch(/<input type="checkbox" name="who" value="kids">/);
    expect(home).not.toContain('data-all'); // it listed too much; /today still shows everything
  });
  it('time and venue dropdowns say what is picked', () => {
    expect(home).toContain('<span data-time-label>Any time</span>');
    expect(home).toContain('<span data-venue-label>All venues</span>');
    expect(page('/', 'from=12')).toContain('<span data-time-label>From 12:00</span>');
    expect(page('/', 'from=12&to=17')).toContain('<span data-time-label>Afternoon</span>');
    expect(page('/', 'venue=royal-commonwealth-pool')).toContain('<span data-venue-label>Royal Commonwealth Pool</span>');
    expect(page('/', 'venue=royal-commonwealth-pool,portobello-swim-centre')).toContain('<span data-venue-label>2 venues</span>');
  });
  it('Has spaces is a switch in the filter bar, in the URL and the summary', () => {
    expect(home).toContain('<label class="switch"><input type="checkbox" role="switch" name="spaces" value="1"><span class="switch__track" aria-hidden="true"></span>Has spaces</label>');
    const on = page('/', 'spaces=1');
    expect(on).toContain('name="spaces" value="1" checked>');
    expect(on).toContain('<span class="tag">Has spaces</span>');
    expect(on).toContain('data-path="/?spaces=1"');
  });
  it('one filter bar: dropdowns, Has spaces, the text filter, then Save view', () => {
    const bar = home.slice(home.indexOf('<div class="filterbar">'), home.indexOf('</form>'));
    const at = (needle: string) => bar.indexOf(needle);
    expect(at('data-time-label')).toBeGreaterThan(-1);
    expect(at('data-time-label')).toBeLessThan(at('data-venue-label'));
    expect(at('data-venue-label')).toBeLessThan(at('class="switch"'));
    expect(at('class="switch"')).toBeLessThan(at('class="quickfilter"'));
    expect(at('class="quickfilter"')).toBeLessThan(at('data-saved'));
    expect(bar).toContain('placeholder="Filter sessions, venues, activities…"');
    expect(bar).not.toMatch(/<input id="qf"[^>]*name=/); // the text filter is never sent to the server
  });
  it('venues are checkboxes with coordinates for Near me', () => {
    expect(home).toMatch(/<input type="checkbox" name="venue" value="royal-commonwealth-pool" data-lat="[-\d.]+" data-lng="[-\d.]+">/);
    expect(home).toContain('data-near-me hidden');
    expect(home).toMatch(/data-venue-find hidden>[\s\S]*<input id="vf" type="search"/); // no name: never in the URL
  });
});

describe('results head', () => {
  it('heading, title and canonical', () => {
    const home = page();
    expect(home).toMatch(/<h1[^>]*>Swimming today<\/h1>/);
    // the front page's link preview covers the whole site, not its default Swim filter
    expect(home).toContain('<title>What&#39;s on in Edinburgh today: swimming, classes, gym, climbing, golf, theatre and film | elfe</title>');
    expect(home).not.toMatch(/Unofficial/i);
    expect(home).toContain('<link rel="canonical" href="https://elfe.cc/">');
    expect(home).toContain('<html lang="en-GB" data-theme="dark">');
    expect(page('/today')).toMatch(/<h1[^>]*>What&#39;s on today<\/h1>/);
    expect(page('/today')).toContain('<link rel="canonical" href="https://elfe.cc/today">');
  });
  it('names kids, days and venues in the heading', () => {
    expect(page('/', 'days=mon,wed,fri&who=kids&from=12')).toMatch(/<h1[^>]*>Swimming for kids on 3 days<\/h1>/);
    expect(page('/', 'days=thu&venue=royal-commonwealth-pool')).toMatch(/<h1[^>]*>Swimming tomorrow at Royal Commonwealth Pool<\/h1>/);
    expect(page('/weekend')).toMatch(/<h1[^>]*>What&#39;s on this weekend<\/h1>/);
  });
  it('a filtered URL is not indexed', () => {
    expect(page('/', 'from=12')).toContain('<meta name="robots" content="noindex">');
    expect(page()).not.toContain('noindex');
  });
  it('summary: date, count and active filters', () => {
    const pool = all.filter((s) => s.cats.includes('pool')).length;
    expect(page()).toMatch(new RegExp(`<p class="summary"><span>Wed 16 Dec</span> · <span data-count>${pool}</span> sessions · <span class="tag tag--kind kind--swim">Swim</span></p>`));
  });
  it('Clear filters only when something differs from the default', () => {
    expect(page()).not.toContain('Clear filters');
    expect(page('/', 'from=12')).toContain('<a class="link-details" href="/" data-clear>Clear filters</a>');
  });
  it('shows when the data was fetched in the header', () => {
    expect(page().split('</header>')[0]).toContain('<p class="status" data-status>Updated 4 min ago</p>');
  });
  it('names stale venues in a banner', () => {
    expect(page('/today', '', [day(all, { staleVenues: [3272] })])).toMatch(/class="banner"[^>]*>[^<]*Royal Commonwealth Pool/);
  });
});

describe('days', () => {
  it('several days are grouped with headings', () => {
    const sat = day([mk({ id: 's', start: '2026-12-19T10:00:00.000Z' })], { date: '2026-12-19' });
    const sun = day([mk({ id: 'u', start: '2026-12-20T10:00:00.000Z' })], { date: '2026-12-20' });
    expect(page('/weekend', '', [sat, sun])).toMatch(/<h2[^>]*>Sat 19 Dec<\/h2>[\s\S]*<h2[^>]*>Sun 20 Dec<\/h2>/);
  });
  it('days beyond the server budget are left for the browser, with a no-JS link', () => {
    const p = page('/', 'days=wed,thu,fri', [day(all), day([], { date: '2026-12-17' })]);
    expect(p).toContain('<section class="day day--pending" data-date="2026-12-18" data-src="/_frag/day/2026-12-18?days=wed,thu,fri">');
    expect(p).toContain('<a href="/?days=fri">Show Fri 18 Dec</a>');
    expect(p).toContain('<span data-count>…</span>');
  });
  it('the results carry the canonical query for the browser', () => {
    expect(page('/weekend', '', [])).toContain('data-query="days=sat,sun&amp;what=all"');
  });
  it('nothing left today points to tomorrow', () => {
    const late = new Date('2026-12-16T23:59:00Z');
    const p = page('/', '', [day(all)], late);
    expect(p).toContain('class="empty"');
    expect(p).toContain('<p>No more swimming today.</p>');
    expect(p).toContain('href="/?days=thu"');
  });
});

describe('page shell', () => {
  it('a segmented switcher for the two sections, the current one marked', () => {
    const head = page().split('</header>')[0];
    expect(head).toContain('<nav class="switcher" aria-label="Sections"><a href="/" aria-current="page">Timetable</a><a href="/lessons">Lessons &amp; coaching</a></nav>');
    expect(head.indexOf('class="switcher"')).toBeLessThan(head.indexOf('class="theme-toggle"')); // tab order follows the eye
  });
  it('self-hosts its fonts: Inter for text, JetBrains Mono for times, both preloaded', () => {
    const head = page().split('</head>')[0];
    expect(head).toContain('<link rel="preload" href="/fonts/inter-latin-wght.woff2" as="font" type="font/woff2" crossorigin>');
    expect(head).toContain('<link rel="preload" href="/fonts/jetbrains-mono-latin-wght.woff2" as="font" type="font/woff2" crossorigin>');
    expect(head).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  });
  it('defaults to dark with a remembered light option', () => {
    const p = page();
    const head = p.split('</head>')[0];
    expect(head).toContain('<meta name="theme-color" content="#0B1220">');
    expect(head.indexOf("localStorage.getItem('elfe.theme')")).toBeGreaterThan(-1);
    expect(head.indexOf("localStorage.getItem('elfe.theme')")).toBeLessThan(head.indexOf('/app.css'));
    expect(p).toMatch(/<button class="theme-toggle" type="button" aria-label="Switch to light theme" hidden>/);
    expect(p).toContain('<script type="module" src="/app.js"></script>');
  });
  it('search box with an icon, and the low-key disclaimer', () => {
    expect(page()).toMatch(/<div class="quickfilter" hidden>[\s\S]*<svg[\s\S]*<input id="qf" type="search"/);
    expect(page()).toContain("elfe isn't affiliated with Edinburgh Leisure, Midlothian Council, Oriam or the climbing walls, clubs, theatres, cinemas and museums it lists.");
  });
});

describe('venue page', () => {
  const rcp = page('/venues/royal-commonwealth-pool');
  it('is the filter page preset to that venue for the week', () => {
    expect(rcp).toMatch(/<h1[^>]*>What&#39;s on this week at Royal Commonwealth Pool<\/h1>/);
    expect(rcp).toContain('<title>Royal Commonwealth Pool timetable: swims, classes and gym this week | elfe</title>');
    expect(rcp).toContain('<link rel="canonical" href="https://elfe.cc/venues/royal-commonwealth-pool">');
    expect(rcp).toMatch(/<input type="checkbox" name="venue" value="royal-commonwealth-pool" data-lat="[-\d.]+" data-lng="[-\d.]+" checked>/);
    expect(count(rcp, 'type="checkbox" name="days"')).toBe(7);
    expect(rcp).not.toContain('noindex');
  });
  it('says "timetable" in the title, with what that page lists', () => {
    const title = (p: string) => p.match(/<title>(.*?)<\/title>/)![1];
    expect(title(page('/venues/royal-commonwealth-pool/swim'))).toBe('Royal Commonwealth Pool timetable: swimming this week | elfe');
    expect(title(page('/venues/royal-commonwealth-pool/kids'))).toBe('Royal Commonwealth Pool timetable: kids&#39; sessions this week | elfe');
    expect(title(page('/venues/braid-hills-golf-course'))).toBe('Braid Hills Golf Course timetable: golf tee times this week | elfe');
    expect(title(page('/venues/alien-rock'))).toBe('Alien Rock timetable: what&#39;s on this week | elfe');
  });
  it('a chip narrows it', () => {
    expect(page('/venues/royal-commonwealth-pool/swim')).toMatch(/<h1[^>]*>Swimming this week at Royal Commonwealth Pool<\/h1>/);
    expect(page('/venues/royal-commonwealth-pool/swim')).toContain('<link rel="canonical" href="https://elfe.cc/venues/royal-commonwealth-pool/swim">');
  });
  it('shows the address, a map link and the official page, no embedded map', () => {
    expect(rcp).toContain('Dalkeith Road, EH16 5BB');
    expect(rcp).toMatch(/<a class="chip" href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=55\.939\d*,-3\.173\d*" target="_blank" rel="noopener">/);
    expect(rcp).toContain('href="https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/" target="_blank" rel="noopener"');
    expect(rcp).toContain('href="/venues"');
    expect(rcp).not.toContain('<iframe');
  });
  it('has a few facts of its own: area, what is on, buses and usual hours', () => {
    const facts = rcp.match(/<dl class="venue-facts">([\s\S]*?)<\/dl>/)![1];
    expect(facts).toContain('<dt>Area</dt><dd>South</dd>');
    expect(facts).toMatch(/<dt>Wed 16 Dec<\/dt><dd>\d+ swims, (\d+ \w[\w ]*, )*(and )?.*between \d\d:\d\d and \d\d:\d\d<\/dd>/);
    expect(facts).toContain(`<dt>Buses</dt><dd>${BUS['royal-commonwealth-pool'].slice(0, -1).join(', ')} and ${BUS['royal-commonwealth-pool'].at(-1)}</dd>`);
    expect(facts).toContain('<dt>Clambers soft play</dt><dd>Mon 09:00–17:00, Tue 09:00–15:30, Wed 10:00–17:00, Thu–Sun 09:00–17:00 <small>(usual hours, checked');
    const hangar = page('/venues/climbing-hangar-edinburgh', '', []);
    expect(hangar).toContain('<dt>Open</dt><dd>Mon–Tue 10:00–22:00, Wed 06:30–22:00, Thu 10:00–22:00, Fri 06:30–21:00, Sat–Sun 09:00–19:00 <small>(usual hours, checked');
    expect(hangar).not.toMatch(/<dt>(This week|Wed 16 Dec)<\/dt>/); // no sessions, no line
    expect(page('/venues/wee-braids-golf-course', '', [])).toContain('<dt>Buses</dt><dd>No Lothian bus stops within a short walk</dd>');
  });
  it('counts a session ending at or after midnight as running to midnight', () => {
    const late = mk({ venueId: base.venueId, start: '2026-12-16T22:00:00.000Z', end: '2026-12-17T00:30:00.000Z', cats: ['pool'], closed: undefined });
    const early = mk({ venueId: base.venueId, start: '2026-12-16T07:00:00.000Z', end: '2026-12-16T08:00:00.000Z', cats: ['pool'], closed: undefined });
    expect(onAtVenue(venueBySlug('royal-commonwealth-pool')!, [day([early, late])])).toEqual({ text: '2 swims', first: '07:00', last: 'midnight' });
  });
  it('names the shown days whose hours are not the usual ones', () => {
    // The venue's week from the clock, not the days rendered: Christmas shows on a page that renders only Monday.
    const xmasWeek = new Date('2026-12-21T09:00:00Z');
    const hangar = page('/venues/climbing-hangar-edinburgh', '', [day([], { date: '2026-12-21' })], xmasWeek);
    expect(hangar).toContain('Sat–Sun 09:00–19:00, but closed Fri 25 Dec; closed Sat 26 Dec <small>(usual hours, checked');
    expect(page('/venues/climbing-hangar-edinburgh', '', [day([])], new Date('2027-02-01T09:00:00Z'))).not.toContain(', but ');
  });
  it('joins equal neighbouring days in the usual hours', () => {
    expect(weekHours(['', '09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', '09:00-17:00', ''])).toBe('Mon–Fri 09:00–17:00, Sat–Sun closed');
    expect(weekHours(['10:00-12:00', '', '', '', '', '', '10:00-12:00,13:00-15:00'])).toBe('Mon–Fri closed, Sat 10:00–12:00, 13:00–15:00, Sun 10:00–12:00');
  });
  it('has the venue as structured data', () => {
    const [ld] = jsonLd(rcp);
    expect(ld).toMatchObject({
      '@context': 'https://schema.org', '@type': 'SportsActivityLocation', name: 'Royal Commonwealth Pool',
      url: 'https://elfe.cc/venues/royal-commonwealth-pool', sameAs: 'https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/',
      address: { '@type': 'PostalAddress', streetAddress: 'Dalkeith Road', postalCode: 'EH16 5BB', addressCountry: 'GB' },
      geo: { '@type': 'GeoCoordinates' },
    });
    expect(jsonLd(page('/venues/braid-hills-golf-course'))[0]['@type']).toBe('GolfCourse');
    expect(jsonLd(page('/')).map((x: any) => x['@type'])).toEqual(['WebSite']); // home: site only, no venue
  });
});

describe('venues index', () => {
  const p = venuesIndexPage();
  it('links every venue, leisure and golf in their own groups, with address and postcode', () => {
    expect(count(p, 'href="/venues/')).toBe(venues.length);
    expect(venues.length).toBe(53); // 24 Edinburgh Leisure (Tumbles is hand-kept) + 5 climbing walls and the ski slope + Oriam + 3 team-sport grounds + 7 theatres + 3 cinemas + 10 museums and galleries
    expect(p).toMatch(/<h2[^>]*>Climbing, skiing and other sports<\/h2>[\s\S]*Alien Rock[\s\S]*Oriam[\s\S]*Goldenacre[\s\S]*Theatres, cinemas and museums<\/h2>[\s\S]*Festival Theatre[\s\S]*Dominion/);
    expect(p).toMatch(/<h1[^>]*>Venues<\/h1>/);
    expect(p).toMatch(/<h2[^>]*>[^<]*<\/h2>[\s\S]*Royal Commonwealth Pool[\s\S]*Tumbles At Portobello[\s\S]*Climbing, skiing[\s\S]*<h2[^>]*>Golf courses<\/h2>[\s\S]*Braid Hills Golf Course/);
    expect(p).toContain('Dalkeith Road, EH16 5BB');
    expect(p).toContain('<link rel="canonical" href="https://elfe.cc/venues">');
  });
});

describe('about', () => {
  const p = aboutPage();
  it('says what it is, where the data comes from, how fresh, and who runs it', () => {
    expect(p).toMatch(/<h1[^>]*>About elfe<\/h1>/);
    expect(p).toContain('not connected to Edinburgh Leisure');
    expect(p).not.toMatch(/Unofficial/i);
    expect(p).toContain('their own timetables and booking systems');
    expect(p).toContain('about 15 minutes');
    expect(p).toContain('<a href="/sources">');
    expect(p).toMatch(/no cookies/i);
    expect(p).toContain('Cloudflare Web Analytics');
    expect(p).toContain('<link rel="canonical" href="https://elfe.cc/about">');
  });
});

describe('data sources page', () => {
  const p = sourcesPage();
  it('names every source and how fresh it is, in plain words, and is linked from every footer', () => {
    expect(p).toMatch(/<h1[^>]*>Where our times come from<\/h1>/);
    for (const s of ["Last checked 20 December 2026", "Footy Addicts", "Edinburgh Leisure&#39;s online timetable", "Oriam&#39;s booking system", "Midlothian Council&#39;s booking system", "The Climbing Hangar&#39;s own website", 'bouldering league', "Eden Rock&#39;s own booking website", 'bustimes.org', 'Christmas Day, Boxing Day and New Year&#39;s Day']) expect(p, s).toContain(s);
    for (const f of ['At most 15 minutes old', 'At most 10 minutes old', 'Up to a day old', 'Up to a week old', 'Up to a month old']) expect(p, f).toContain(f);
    expect(p).not.toMatch(/\b(API|cron|cache|D1|JSON|scrap)/i); // for people, not developers
    expect(p).toContain('<link rel="canonical" href="https://elfe.cc/sources">');
    expect(page('/')).toContain('<a href="/sources">Data sources</a>');
  });
});

it('marks golf courses in the venue picker (Near me skips them unless Golf is on)', () => {
  const h = page('/');
  expect(h).toMatch(/value="braid-hills-golf-course"[^>]*data-only="golf"/);
  expect(h).toMatch(/value="filmhouse"[^>]*data-only="film"/);
  expect(h).not.toMatch(/value="royal-commonwealth-pool"[^>]*data-only/);
});

it('a single-day page still has a day h2 (hidden) so headings go h1 → h2 → h3', () => {
  expect(page('/')).toMatch(/<h2 class="visually-hidden">[^<]+<\/h2>/);
});

it('has a live region outside the swapped results, for announcing filter changes', () => {
  const h = page('/');
  const live = h.indexOf('data-announce');
  expect(live).toBeGreaterThan(-1);
  expect(h.slice(live - 200, live)).toMatch(/aria-live="polite"/);
  expect(live < h.indexOf('id="results-area"') || live > h.lastIndexOf('</div>', h.indexOf('<footer'))).toBe(true);
});

it('results carry the canonical address for the browser to write (venue pages keep their path)', () => {
  expect(page('/venues/royal-commonwealth-pool')).toContain('data-path="/venues/royal-commonwealth-pool"');
  expect(page('/', 'days=sat,sun')).toContain('data-path="/?days=sat,sun"');
});

describe('empty line says what was asked for', () => {
  const now = new Date('2026-12-16T12:00:00Z'); // Wed: weekend = Sat 19, Sun 20
  const line = (path: string, q = '') => emptyLine(parseView(path, new URLSearchParams(q), now)!, now);
  it('names the activity, the days and the venue', () => {
    expect(line('/weekend/team')).toBe('No team sports this weekend.');
    expect(line('/tomorrow/climb')).toBe('No climbing tomorrow.');
    expect(line('/', 'days=sat&what=swim&venue=warrender-swim-centre')).toBe('No swimming on Sat 19 Dec at Warrender Swim Centre.');
    expect(line('/', 'days=mon,tue&what=team,snow')).toBe('No team sports & snowsports on the days you picked.');
    expect(line('/today', '')).toBe('Nothing more today.');
    expect(line('/tomorrow', '')).toBe('Nothing tomorrow.');
    expect(line('/weekend', '')).toBe('Nothing this weekend.');
  });
  it('names the time window, so an empty evening doesn\'t read as an empty day', () => {
    expect(line('/', 'what=swim&from=20')).toBe('No swimming today after 20:00.');
    expect(line('/tomorrow/swim', 'from=17')).toBe('No swimming tomorrow in the evening.');
    expect(line('/', 'days=sat&what=gym&from=9&to=11')).toBe('No gym sessions on Sat 19 Dec between 09:00 and 11:00.');
    expect(line('/today', 'to=12')).toBe('Nothing today in the morning.');
  });
  it('rides along for the browser, escaped', () => {
    expect(page('/weekend/team', '', [])).toContain('data-empty="No team sports this weekend."');
  });
});

describe('every venue down and nothing cached', () => {
  const down = venues.filter((v) => !v.golf).map((v) => v.postId);
  it('says so with a joke and a link to the official timetable, not a 17-name banner', () => {
    const h = page('/', '', [day([], { staleVenues: down })]);
    expect(h).toContain('class="empty empty--down"');
    expect(h).toContain('href="https://www.edinburghleisure.co.uk/venues/"');
    expect(h).not.toContain('Couldn\'t reach');
    expect(h).not.toContain('<p>No more swimming today');
  });
  it('says so for golf too, when every course is down', () => {
    const golf = venues.filter((v) => v.golf).map((v) => v.postId);
    expect(page('/', 'what=golf', [day([], { staleVenues: golf })])).toContain('class="empty empty--down"');
    expect(page('/', 'what=golf', [day([], { staleVenues: golf.slice(1) })])).not.toContain('class="empty empty--down"');
  });
  it('a single venue page links to that venue\'s official page', () => {
    const rcp = venueBySlug('royal-commonwealth-pool')!;
    const h = page('/venues/royal-commonwealth-pool', '', [day([], { staleVenues: [rcp.postId] })]);
    const down = h.slice(h.indexOf('empty--down'));
    expect(h.indexOf('empty--down')).toBeGreaterThan(-1);
    expect(down.slice(0, down.indexOf('</div>'))).toContain(`href="${rcp.url}"`);
  });
  it('some venues down is still the usual banner', () => {
    expect(page('/', '', [day(all, { staleVenues: down.slice(0, 2) })])).toContain('Couldn\'t reach');
  });
});

describe('saved filters', () => {
  const run = (o: { saved?: string | null; key?: string; path?: string; search?: string; referrer?: string }) => {
    let to = '';
    const loc = { pathname: o.path ?? '/', search: o.search ?? '', origin: 'https://elfe.cc', replace: (u: string) => { to = u; } };
    new Function('localStorage', 'location', 'document', SAVED_BOOT_JS)({ getItem: (k: string) => (k === (o.key ?? 'elfe.saved') ? o.saved ?? null : null) }, loc, { referrer: o.referrer ?? '' });
    return to;
  };
  it('opens the bare front page with the saved filters when arriving from elsewhere', () => {
    expect(run({ saved: 'what=gym&from=17' })).toBe('/?what=gym&from=17');
    expect(run({ saved: 'what=gym', referrer: 'https://www.google.com/' })).toBe('/?what=gym');
  });
  it('leaves it alone without a save, with a query, on other pages, and for links inside elfe (Clear filters)', () => {
    expect(run({})).toBe('');
    expect(run({ saved: 'what=gym', search: '?what=swim' })).toBe('');
    expect(run({ saved: 'what=gym', path: '/venues/leith-victoria-swim-centre' })).toBe('');
    expect(run({ saved: 'what=gym', referrer: 'https://elfe.cc/?what=swim' })).toBe('');
  });
  it('/lessons opens with its own save, never the timetable\'s, under the same rules', () => {
    expect(run({ saved: 'sport=tennis&level=tennis-red-1', key: 'elfe.saved.lessons', path: '/lessons' })).toBe('/lessons?sport=tennis&level=tennis-red-1');
    expect(run({ saved: 'what=gym', path: '/lessons' })).toBe('');
    expect(run({ saved: 'sport=tennis', key: 'elfe.saved.lessons' })).toBe(''); // and / never opens with the lessons save
    expect(run({ saved: 'sport=tennis', key: 'elfe.saved.lessons', path: '/lessons', search: '?days=sat' })).toBe('');
    expect(run({ saved: 'sport=tennis', key: 'elfe.saved.lessons', path: '/lessons', referrer: 'https://elfe.cc/' })).toBe('');
  });
  it('the page has the boot script and a Save filters control that app.js reveals', () => {
    const p = page();
    expect(p).toContain(SAVED_BOOT_JS);
    expect(p).toMatch(/<div class="saved" data-saved hidden>[\s\S]*<button type="button" class="chip" data-save[^>]*>[\s\S]*Save view[\s\S]*data-forget aria-label="Reset filters and forget the saved view" hidden>Reset</);
  });
});
