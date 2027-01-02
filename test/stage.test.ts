import { describe, it, expect, vi, afterEach } from 'vitest';
import { FAMILY, ageOf, clock, datedFrom, dateRange, isoWeek, minutes, parseBedlamWeek, parseCapital, parseChurchHill, parseFilm, parseLyceum, parseLyceumList, parseCouncil, parseDynamicList, parseDynamicPage, parseFruitmarket, parseNmsEvent, parseNmsExhibition, parseRsa, parseTraverse, parseTraverseList, prices, siteJob, SITES, text } from '../src/providers/sites';
import type { Museums } from '../src/providers/museums';
import { onlyFor, PROVIDERS, providersFor } from '../src/providers';
import { duration, stageSlots, type Show } from '../src/providers/stage';
import { venueBySlug } from '../src/venues';

const RANGE: [string, string] = ['2026-12-28', '2027-01-05'];
const F = 'https://www.filmhouse.org.uk';

// Each site's page, cut down to the markup its parser reads (Dec 2026).
const showing = (id: number, start: string, end: string, stock = 'InStock') => ({ '@type': 'ScreeningEvent', startDate: start, endDate: end, url: `${F}/checkout/showing/whisky-galore/${id}/`, offers: { '@type': 'Offer', availability: `https://schema.org/${stock}` } });
const filmPage = (events: object[], film: object = {}) => `<script type="application/ld+json">{"@type":"MovieTheater"}</script><script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'Movie', name: 'Whisky Galore&#33;', description: 'NOT STORED', contentRating: 'U', duration: 'PT1H24M', genre: 'Comedy', actor: [{ '@type': 'Person', name: 'NOT STORED' }], ...film }, ...events] })}</script>`;
const FILM = filmPage([showing(1, '2026-12-28T15:30:00+00:00', '2026-12-28T17:14:00+00:00'), showing(2, '2026-12-30T15:00:00+00:00', '2026-12-30T16:44:00+00:00', 'SoldOut'), showing(3, '2027-02-01T15:00:00+00:00', '2027-02-01T16:44:00+00:00')]);

const perf = (id: string, time: string, status: string, price: string) => `<li class="event-instance__time-list--item"><p class="time">${time}</p><cog-booking status="${status}" static><a href="https://www.capitaltheatres.com/book-online/${id}/">Book now</a><p class="btn disabled">Sold out</p></cog-booking><p class="event-instance__price"> ${price} </p></li>`;
const CAPITAL = `<h1 id="dialogTitle" class="sr-text">Main menu</h1><h1 class="x"> The Adventures of Pinocchio </h1><dl><dt>Show times</dt> <div>Various times</div><dt>Running time</dt> <dd><p>Approx. 2 hours 10 minutes (including a 20 min interval)</p></dd><dt>Age suitability</dt><dd><p>3+ and their families</p></dd></dl>
<ul>${perf('11', '2pm', 'sold-out', '')}${perf('12', '7pm', 'last-few', '&pound;15.00 - &pound;40.00')}${perf('13', '2pm', 'general-booking', '£40.00')}</ul>`;
const inst = (date: string, id: string) => ({ date, booking_url: `https://www.capitaltheatres.com/book-online/${id}/`, iframe_id: id });
const ITEM = { id: 'pinocchio', type: 'event', venue: ['kings-theatre'], genre: ['musical', 'family'], instances: [inst('2026-12-29 14:00:00', '11'), inst('2026-12-29 19:00:00', '12'), inst('2026-12-30 14:00:00', '13'), inst('2027-01-16 14:00:00', '14')] };

const traverse = (room: string, length = 'Approx 90 mins plus interval') => `<span class="c-page-header__title-text"> Alan Carr: Warm Up </span>
${[['Venue', room], ['Price', '£26'], ['Duration ', length], ['Age Guide', 'STRICTLY 14+ Do not admit children']].map(([k, v]) => `<span class="c-metadata__key">${k}</span><span class="c-metadata__value"> ${v} </span>`).join('')}
<div class="c-instance"><h3 class="c-instance__date h"><time>Mon 4 Jan</time></h3><time class="c-instance__time h">7:30pm</time><a :href="x ? false : 'https://www.traverse.co.uk/book?id=349002'">Book</a></div>`;
const event = (slug: string, ...ds: string[]) => `<a href="https://www.traverse.co.uk/whats-on/${slug}" class="c-event" style="x"><h3>x</h3>${ds.map((d) => `<time datetime="${d}T19:30:00+00:00">x</time>`).join('')}</a>`;

describe('reading their text', () => {
  it('reads running times, and gives up when an interval of unknown length comes on top', () => {
    expect(['Approx. 2 hours 10 minutes (including a 20 min interval)', '2 hours (including a 20 min interval)', 'Approx. 1hour, 55 mins (including 20 min interval)', 'Approx. 45 minutes, no interval', 'Approx 90 mins plus interval', 'TBC'].map(minutes)).toEqual([130, 120, 115, 45, undefined, undefined]);
  });
  it('reads ages, prices, clock times and dates without a year', () => {
    expect(['STRICTLY 14+ Do not', '3+ and their families', 'Suitable for all ages', 'TBC', 'Age 12 + (Guideline)'].map(ageOf)).toEqual(['14+', '3+', 'All ages', undefined, '12+']);
    expect(['£26', '£40.00', '£15.00 - £40.50', 'Free'].map(prices)).toEqual(['£26', '£40', '£15–£40.50', undefined]);
    expect(['7:30pm', '2pm', '12pm', '12.15am', '19:30', '7', 'late'].map(clock)).toEqual(['19:30', '14:00', '12:00', '00:15', '19:30', undefined, undefined]);
    expect(datedFrom('Tue 29 Dec', '2026-12-28')).toBe('2026-12-29');
    expect(datedFrom('Mon 4 Jan', '2026-12-28')).toBe('2027-01-04');
    expect(dateRange(new Date('2026-06-30T23:30:00Z'))).toEqual(['2026-07-01', '2026-07-09']); // already tomorrow in London
    expect(text('<b>Tom &amp; Jerry&#39;s</b>&nbsp; &#x1F600; &madeup;')).toBe("Tom & Jerry's 😀 &madeup;");
  });
  it('writes lengths as people say them', () => expect([45, 60, 84, 130].map(duration)).toEqual(['45 min', '1h', '1h 24m', '2h 10m']));
});

describe('parseFilm', () => {
  it('keeps the showings in range, and only facts', () => {
    const s = parseFilm(FILM, `${F}/movie/whisky-galore/`, 'filmhouse', RANGE)!;
    expect(s).toEqual({ title: 'Whisky Galore!', venue: 'filmhouse', details: `${F}/movie/whisky-galore/`, kids: true, age: 'U', genre: 'Comedy', length: 84, times: [
      { id: '1', start: '2026-12-28 15:30', mins: 104, book: `${F}/checkout/showing/whisky-galore/1/` },
      { id: '2', start: '2026-12-30 15:00', mins: 104, book: `${F}/checkout/showing/whisky-galore/2/`, badge: 'Sold out' },
    ] });
    expect(JSON.stringify(s)).not.toContain('NOT STORED');
  });
  it('is null with nothing in range, and refuses booking links to anywhere else', () => {
    expect(parseFilm(filmPage([]), `${F}/movie/x/`, 'filmhouse', RANGE)).toBeNull();
    expect(parseFilm(filmPage([{ ...showing(1, '2026-12-28T15:30:00Z', ''), url: 'https://evil.example/checkout/showing/x/1/' }]), `${F}/movie/x/`, 'filmhouse', RANGE)).toBeNull();
    expect(parseFilm('<script type="application/ld+json">{broken</script>', `${F}/movie/x/`, 'filmhouse', RANGE)).toBeNull();
  });
  it('gives London times in summer, whatever offset they send', () => {
    const at = (start: string) => parseFilm(filmPage([showing(1, start, start)], { contentRating: 'TBC' }), `${F}/movie/x/`, 'filmhouse', ['2027-07-01', '2027-07-02'])!;
    expect(at('2027-07-01T19:30:00+01:00').times[0].start).toBe('2027-07-01 19:30');
    expect(at('2027-07-01T18:30:00Z').times[0].start).toBe('2027-07-01 19:30');
    expect(at('2027-07-01T18:30:00Z')).not.toHaveProperty('age');
  });
});

describe('parseCapital', () => {
  it('takes times from their list, and price, length, age and sold out from the show page', () => {
    const s = parseCapital(ITEM, CAPITAL, 'https://www.capitaltheatres.com/shows/pinocchio/', RANGE);
    expect(s).toMatchObject({ title: 'The Adventures of Pinocchio', venue: 'kings-theatre', kids: true, age: '3+', genre: 'Musical', length: 130 });
    expect(s.times).toEqual([
      { id: '11', start: '2026-12-29 14:00', mins: 130, book: 'https://www.capitaltheatres.com/book-online/11/', badge: 'Sold out' },
      { id: '12', start: '2026-12-29 19:00', mins: 130, book: 'https://www.capitaltheatres.com/book-online/12/', price: '£15–£40', badge: 'Few left' },
      { id: '13', start: '2026-12-30 14:00', mins: 130, book: 'https://www.capitaltheatres.com/book-online/13/', price: '£40' },
    ]);
  });
  it('fails loudly when the page changed shape, so the last good copy stays', () => {
    expect(() => parseCapital(ITEM, '<h1>New site</h1>', 'u', RANGE)).toThrow('did the page change');
  });
});

describe('parseTraverse', () => {
  it('reads an event, with no end when an interval comes on top', () => {
    expect(parseTraverse(traverse('Traverse 1'), 'https://www.traverse.co.uk/whats-on/alan-carr-warm-up', RANGE)).toEqual({
      title: 'Alan Carr: Warm Up', venue: 'traverse-theatre', details: 'https://www.traverse.co.uk/whats-on/alan-carr-warm-up', age: '14+',
      times: [{ id: '349002', start: '2027-01-04 19:30', book: 'https://www.traverse.co.uk/book?id=349002', price: '£26', room: 'Traverse 1' }],
    });
  });
  it('leaves out events elsewhere', () => expect(parseTraverse(traverse('Online'), 'u', RANGE)).toBeNull());
});

const lyInstance = (day: string, at: string, id: number, said = 'syncValue') => `<li><event-manager :availability-data="{ &#039;availabilityOverride&#039; : &#039;${said}&#039;, }" :button-data="{ &#039;buttonDefaultUrl&#039; : &#039;https://lyceum.org.uk/book/instance/${id}&#039;, }" class="c-instance"><h4 class="c-instance__date"><time>${day} <span class="c-instance__datetime">${at}</span></time></h4></event-manager></li>`;
const LYCEUM = `<h1 class="c-page-header__title "> A Christmas Carol </h1><event-manager mode="entry">Book</event-manager>${lyInstance('Tue 29 Dec', '7pm', 1, 'Selling Fast')}${lyInstance('Sat 2 Jan', '2pm', 2, 'Sold Out')}${lyInstance('Sat 30 Jan', '2pm', 3)}
<dt class="c-meta__key">Age</dt><dd class="c-meta__value">7+</dd><dt class="c-meta__key">Running Time</dt><dd class="c-meta__value">Approx. 1hour, 55 mins (including 20 min interval)</dd>`;
const lyCard = (slug: string, title: string, ...ds: string[]) => `<div class="c-media c-media--event"><h3 class="c-media__title "> ${title} </h3>${ds.map((d) => `<time datetime="${d}T19:00:00+00:00">x</time>`).join('')}<a href="https://lyceum.org.uk/events/${slug}">More info</a></div>`;

describe('the Lyceum', () => {
  it('reads times, age and length, and says sold out only when the page does', () => {
    expect(parseLyceum(LYCEUM, 'u', RANGE)).toEqual({ title: 'A Christmas Carol', venue: 'royal-lyceum-theatre', details: 'u', age: '7+', length: 115, times: [
      { id: '1', start: '2026-12-29 19:00', mins: 115, book: 'https://lyceum.org.uk/book/instance/1' },
      { id: '2', start: '2027-01-02 14:00', mins: 115, book: 'https://lyceum.org.uk/book/instance/2', badge: 'Sold out' },
    ] });
    expect(() => parseLyceum('<h1>New</h1>', 'u', RANGE)).toThrow('did the page change');
  });
  it('lists shows, not cheap-seat copies of them, courses or gift vouchers', () => {
    const html = lyCard('carol', 'A Christmas Carol', '2026-11-28', '2027-01-03') + lyCard('carol-secret-seats', 'A Christmas Carol - SECRET SEATS', '2026-12-02', '2027-01-03') + lyCard('short', 'Young Artists: Short Courses', '2027-01-04') + lyCard('vouchers', 'Gift Vouchers');
    expect(parseLyceumList(html)).toEqual([{ url: 'https://lyceum.org.uk/events/carol', from: '2026-11-28', to: '2027-01-03' }]);
  });
});

describe('Church Hill Theatre', () => {
  const when = (iso: string, id: string, extra = '') => `{\\"firstInstanceDateTime\\":\\"${iso}\\",\\"bookingUrl\\":\\"https://tickets.example/x\\",\\"soldOut\\":false${extra},\\"id\\":\\"${id}\\"}`;
  const event = (slug: string, type: string, ...ps: string[]) => `\\"performances\\":[${ps.join(',')}],\\"slug\\":\\"${slug}\\",\\"type\\":[\\"${type}\\"]`;
  const card = (slug: string, title: string, venue = 'Church Hill Theatre') => `<a class="w" href="/events/${slug}"><h3>${title}</h3><p>${venue}</p></a>`;
  it('takes each show\'s own times from the page data, as London time, and skips 4 am placeholders', () => {
    const html = card('darling', 'Home, I&#x27;m Darling') + card('messiah', 'Messiah', 'Usher Hall') + event('messiah', 'music', when('2027-07-01T18:30:00.000Z', 'aaaaaaaaaaaa')) + event('darling', 'family', when('2027-07-01T18:30:00.000Z', 'bbbbbbbbbbbb'), when('2027-07-02T03:00:00.000Z', 'cccccccccccc'));
    expect(parseChurchHill(html, ['2027-07-01', '2027-07-09'])).toEqual([{ title: "Home, I'm Darling", venue: 'church-hill-theatre', details: 'https://cultureedinburgh.com/events/darling', kids: true, genre: 'Family', times: [{ id: 'bbbbbbbbbbbb', start: '2027-07-01 19:30', book: 'https://tickets.example/x' }] }]);
    expect(parseChurchHill(html, RANGE)).toEqual([]); // nothing on this week is fine
    expect(() => parseChurchHill('<h1>New site</h1>', RANGE)).toThrow('did the page change');
  });
});

describe('Bedlam', () => {
  const B = 'https://tickets.bedlamtheatre.co.uk/', time = (iso: string, a: string, b: string) => `<span data-time="${iso}"><time datetime="${a}">x</time><time datetime="${b}">x</time></span>`;
  const home = `<h2>Upcoming events</h2><article><a href="${B}ledger/">Ledger</a><time datetime="2026-12-30">x</time><time datetime="2027-01-20">x</time></article><article><a href="${B}ball/">Andromeda&#x27;s Dance</a><time datetime="2027-01-02">x</time>${time('2027-01-02T21:00:00+00:00', '21:00', '01:30')}</article><article><a href="${B}later/">Later</a><time datetime="2027-02-02">x</time></article>`;
  const week = `<details data-date="2027-01-04"><a class="event soldout" href="${B}ledger/7/">${time('2027-01-04T19:30:00+00:00', '19:30', '21:15')}</a><a class="event available" href="https://evil.example/ledger/8/">${time('2027-01-04T19:30:00+00:00', '19:30', '21:15')}</a></details>`;
  it('opens a calendar page per week of a run, takes a single date from the list, and leaves later shows alone', async () => {
    const asked: string[] = [];
    const shows = <Show[]>await SITES.bedlam(async (u) => { asked.push(u.slice(B.length)); return u === B ? home : u.endsWith('W01') ? week : '<details data-date="x"></details>'; }, RANGE);
    expect(asked).toEqual(['', 'ledger/?date=2026-W53', 'ledger/?date=2027-W01']);
    expect(shows.map((s) => [s.title, s.times])).toEqual([
      ['Ledger', [{ id: '7', start: '2027-01-04 19:30', mins: 105, book: `${B}ledger/7/`, badge: 'Sold out' }]],
      ["Andromeda's Dance", [{ id: 'ball', start: '2027-01-02 21:00', mins: 270, book: `${B}ball/` }]], // past midnight
    ]);
    expect(await SITES.bedlam(async () => '<h2>Upcoming events</h2>', RANGE)).toEqual([]); // students are away
    await expect(SITES.bedlam(async () => '<h1>New shop</h1>', RANGE)).rejects.toThrow('did the page change');
    expect(() => parseBedlamWeek('<p>x</p>', 'u', RANGE)).toThrow('no calendar');
  });
  it('knows ISO weeks around New Year', () => expect(['2026-12-31', '2027-01-03', '2027-01-04', '2027-12-31'].map(isoWeek)).toEqual(['2026-W53', '2026-W53', '2027-W01', '2027-W52']));
});

describe('reading a whole site', () => {
  it('asks Traverse for the next page only while events there could be in range, and opens only those in range', async () => {
    const asked: string[] = [], T = 'https://www.traverse.co.uk/whats-on';
    const pages: Record<string, string> = {
      [T]: event('long-run', '2026-12-01', '2027-01-30') + event('alan-carr-warm-up', '2027-01-04') + `<a href="${T}/page-2">2</a>`,
      [`${T}/page-2`]: event('later', '2027-02-01') + `<a href="${T}/page-3">3</a>`,
    };
    const shows = await SITES.traverse(async (u) => { asked.push(u.slice(T.length)); return pages[u] ?? traverse('Traverse 1'); }, RANGE);
    expect(asked).toEqual(['', '/long-run', '/alan-carr-warm-up', '/page-2']);
    expect(shows).toHaveLength(2);
    expect(parseTraverseList(pages[T])[0]).toEqual({ url: `${T}/long-run`, from: '2026-12-01', to: '2027-01-30' });
  });
  it('fails when a cinema has no showings at all, but lets a theatre be dark', async () => {
    const map = `<loc>${F}/movie/a/</loc><loc>${F}/checkout/x/</loc><loc>${F}/news/</loc>`, asked: string[] = [];
    const get = async (u: string) => { asked.push(u); return u.endsWith('.xml') ? map : filmPage([]); };
    await expect(SITES.filmhouse(get, RANGE)).rejects.toThrow('no showings');
    expect(asked).toEqual([`${F}/sitemap.xml`, `${F}/movie/a/`]); // never /checkout
    expect(await SITES.capital(async () => JSON.stringify([{ ...ITEM, instances: [] }]), RANGE)).toEqual([]);
  });
});

describe('a site\'s daily read', () => {
  afterEach(() => { vi.useRealTimers(); });
  const read = async (answer: (url: string) => Response, parts?: number, part = 0) => {
    vi.useFakeTimers({ now: new Date('2026-12-28T04:23:00Z') });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), asked: [string, number][] = [], blocked = new Set<string>();
    const fetch = (async (u: RequestInfo | URL) => { asked.push([String(u), Date.now()]); return answer(String(u)); }) as typeof globalThis.fetch;
    const job = siteJob<Show[]>('filmhouse', parts).refresh({ fetch, cache: {} as Cache, now: () => new Date(), venueIds: [], blocked }, part);
    await vi.runAllTimersAsync();
    const shows = await job, why = warn.mock.calls.flat().join('\n');
    warn.mockRestore();
    return { shows, asked, why, blocked };
  };
  const site = (films: number, page: (u: string) => Response = () => new Response(FILM)) => (u: string) =>
    (u.endsWith('.xml') ? new Response(Array.from({ length: films }, (_, i) => `<loc>${F}/movie/${i}/</loc>`).join('')) : page(u));

  it('asks 3 s apart, skips a page that is gone, and retries a server error once', async () => {
    let down = true;
    const r = await read(site(3, (u) => (u.endsWith('/0/') ? new Response('', { status: 404 }) : u.endsWith('/1/') && down ? ((down = false), new Response('', { status: 503 })) : new Response(FILM))));
    expect(r.shows).toHaveLength(2);
    expect(r.asked.map(([u]) => u.slice(F.length))).toEqual(['/sitemap.xml', '/movie/0/', '/movie/1/', '/movie/1/', '/movie/2/']);
    expect(r.asked.every(([, t], i, a) => !i || t - a[i - 1][1] >= 3000)).toBe(true);
  });
  it('stops at a 403, and says which site', async () => {
    const r = await read(site(3, () => new Response('', { status: 403 })));
    expect([r.shows, r.asked.length, [...r.blocked]]).toEqual([null, 2, ['www.filmhouse.org.uk']]);
  });
  it('never asks for more pages than one call may, and reads a big cinema in parts that cover it once', async () => {
    const all = await read(site(60));
    expect([all.shows, all.asked.length]).toEqual([null, 48]);
    expect(all.why).toContain('over 48 pages');
    const films: string[] = [];
    for (const p of [0, 1, 2]) films.push(...(await read(site(60), 3, p)).asked.slice(1).map(([u]) => u));
    expect([films.length, new Set(films).size]).toEqual([60, 60]);
  });
});

const film = parseFilm(FILM, `${F}/movie/whisky-galore/`, 'filmhouse', RANGE)!;
const carr = parseTraverse(traverse('Traverse 1'), 'https://www.traverse.co.uk/whats-on/alan-carr-warm-up', RANGE)!;
const pinocchio = parseCapital(ITEM, CAPITAL, 'https://www.capitaltheatres.com/shows/pinocchio/', RANGE);

describe('stageSlots', () => {
  it('turns showings into sessions on the dates asked for', () => {
    expect(stageSlots([film], ['2026-12-28'], 'Filmhouse', 'film')).toEqual([expect.objectContaining({
      id: 's1', title: 'Whisky Galore!', start: '2026-12-28T15:30:00.000Z', end: '2026-12-28T17:14:00.000Z', cats: ['film', 'kids-family'], sub: 'Comedy · 1h 24m', age: 'U', spaces: null, ask: true, cal: true,
    })]);
    expect(stageSlots([film], ['2026-12-30'], 'Filmhouse', 'film')[0]).toMatchObject({ spaces: 0, badge: 'Sold out' });
    expect(stageSlots([carr], ['2027-01-04'], 'Traverse Theatre', 'theatre')[0]).toMatchObject({ end: '', sub: '£26', room: 'Traverse 1' });
  });
  it('is asked for only when Theatre or Film is ticked, never for "All"', () => {
    const names = (what: Parameters<typeof providersFor>[0]) => providersFor(what, []).map((p) => p.name);
    expect(names(['film'])).toEqual(['Filmhouse', 'Dominion Cinema', 'Scotsman Picturehouse']);
    expect(names(['theatre'])).toEqual(['Capital Theatres', 'Traverse Theatre', 'Royal Lyceum Theatre', 'Church Hill Theatre', 'Bedlam Theatre']);
    expect(names([])).not.toContain('Filmhouse');
    expect(names([])).toHaveLength(PROVIDERS.length - 16); // and not the golf simulator or the museums
    expect(['filmhouse', 'kings-theatre', 'braid-hills-golf-course', 'oriam', 'craiglockhart-leisure-tennis-centre', 'tumbles-at-portobello'].map((s) => onlyFor(venueBySlug(s)!))).toEqual(['film', 'theatre', 'golf', undefined, undefined, undefined]);
  });
});

const ld = (...starts: string[]) => starts.map((s) => `<script type="application/ld+json">{"@type": "Event", "startDate": "${s}", "description": "For children\nand families"}</script>`).join('');
const nmsHtml = (title: string, when: string, venue: string, price: string, rest = '') => `<h1 class="c-page-header__title "> ${title} </h1><p class="c-page-header__datetime "><span><svg></svg></span><span>${when}</span></p><p class="c-page-header__location"><span>${venue}</span></p><p class="c-page-header__pricing">${price}</p>${rest}`;
const SCOTLAND = 'National Museum of Scotland', N = 'https://www.nms.ac.uk';
describe('National Museums Scotland', () => {
  const R: [string, string] = ['2026-12-28', '2027-01-05'];
  const event = (when: string, venue: string, price: string, ...starts: string[]) => parseNmsEvent(nmsHtml('Find &amp; Out', when, venue, price, ld(...starts)), `${N}/events/find-out`, R);
  it('reads an event page: its dates in range, the end from its hours, price, drop-in and who it is for', () => {
    expect(event('Fridays 13:30 – 16:00', SCOTLAND, 'Free, drop-in', '2027-01-01T13:30:00+00:00', '2027-01-08T13:30:00+00:00')).toEqual({
      title: 'Find & Out', venue: 'national-museum-of-scotland', details: `${N}/events/find-out`, kids: true,
      times: [{ id: 'find-out-202701011330', start: '2027-01-01 13:30', mins: 150, dropIn: true, price: 'Free' }],
    });
    const two = event('10:30 - 12:00 or 13:00 - 14:30', 'National Museums Collection Centre', '£10 (Members £9)', '2027-01-04T13:00:00+00:00')!;
    expect(two.times[0]).toMatchObject({ mins: 90, price: '£10' });
    expect(event('Mondays', SCOTLAND, 'Tickets from £4', '2027-01-04T10:00:00+00:00')!.times[0]).toEqual({ id: 'find-out-202701041000', start: '2027-01-04 10:00', price: 'From £4' }); // no end given
  });
  it('leaves out museums too far away, members-only events, and events with no dates', () => {
    expect(event('10:00 - 12:00', 'National Museum of Flight', 'Free', '2027-01-04T10:00:00+00:00')).toBeNull();
    expect(event('18:00 - 21:00', SCOTLAND, '£8 per Member', '2027-01-04T18:00:00+00:00')).toBeNull();
    expect(event('Mon 28 – Thu 31 Dec', SCOTLAND, 'Free')).toBeNull();
  });
  it('reads an exhibition page, with or without a year on its first date', () => {
    const show = (when: string) => parseNmsExhibition(nmsHtml('Warriors', when, SCOTLAND, 'Free admission'), 'u', R);
    expect(show('Saturday 27 June 2026 &ndash; Sunday 16 May 2027')).toEqual({ title: 'Warriors', venue: 'national-museum-of-scotland', from: '2026-06-27', until: '2027-05-16', details: 'u', price: 'Free' });
    expect(show('1 Jan - 16 May 2027')).toMatchObject({ from: '2027-01-01' });
    expect(show('Sat 12 Jun 2027 - Sun 14 Nov 2027')).toBeNull(); // not yet
    expect(show('Until further notice')).toBeNull();
  });
  it('fails, keeping the last good row, when the site no longer lists events or exhibitions', async () => {
    const warriors = nmsHtml('Warriors', '27 Jun 2026 - 16 May 2027', SCOTLAND, 'Free');
    const site = (...urls: string[]) => SITES.nms(async (u) => (u.endsWith('.xml') ? urls.map((x) => `<loc>${N}/${x}</loc>`).join('') : u.includes('/events/') ? null : warriors), R);
    expect(await site('events/gone', 'exhibitions/w')).toMatchObject({ events: [], exhibitions: [{ title: 'Warriors' }] });
    await expect(site('exhibitions/w')).rejects.toThrow('did the site change');
    await expect(site('events/gone')).rejects.toThrow('did the site change');
  });
});

describe('the other museums', () => {
  it('knows a family event by its description, not any age', () => {
    for (const s of ['FOR AGES 4-6: JOIN', 'aged 6-12', 'your little one', 'family fun', 'for children']) expect(FAMILY.test(s), s).toBe(true);
    for (const s of ['for 18-30 year olds', 'aged 18 and over', 'a guided tour']) expect(FAMILY.test(s), s).toBe(false);
  });
  const R: [string, string] = ['2027-01-20', '2027-01-28'];
  const json = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  const nlsCard = (slug: string, type: string, when: string, status = '') => `<div class="card card--blue "><a class="card__link" href="/whats-on/${slug}">${slug}</a><div class="card__status">${status}</div><div class="card__meta">${type}</div><div class="card__meta">${when}</div></div>`;
  const nlsPage = (where: string) => `<a class="page-header__meta-link" href="x">Families</a><div class="page-header__meta-label">Location</div> <div class="page-header__meta-value">${where}</div><div class="page-header__meta-label">Price</div> <div class="page-header__meta-value">Free <a href="https://www.eventbrite.co.uk/e/1?a=1&amp;b=2">Book</a></div>`;
  it('National Library: reads pages until the week is over, and leaves out online events and permanent displays', async () => {
    const asked: string[] = [];
    const pages: Record<string, string> = {
      '': nlsCard('treasures/', 'Exhibition', 'Permanent') + nlsCard('rain/', 'Exhibition', '19 June 2026 to 30 April 2027') + nlsCard('bookbug/?d=20270121', 'Workshop', '21 January 2027, 10:30AM to 12:00PM'),
      '?sid=&p=2': nlsCard('maps/', 'Tutorial', '22 January 2027, 10:00AM to 11:30AM') + nlsCard('talk/', 'Talk', '27 January 2027, 6:00PM to 7:45PM', 'Status: Fully booked') + nlsCard('later/', 'Talk', '3 February 2027, 6:00PM to 7:00PM'),
    };
    const out = await SITES.nls(async (u) => { const p = u.replace('https://www.nls.uk/whats-on/', ''); asked.push(p); return pages[p] ?? nlsPage(p === 'maps/' ? 'Online' : 'George IV Bridge, Edinburgh'); }, R) as Museums;
    expect(asked).toEqual(['', 'rain/', 'bookbug/?d=20270121', '?sid=&p=2', 'maps/', 'talk/']);
    expect(out.exhibitions).toMatchObject([{ title: 'rain/', from: '2026-06-19', until: '2027-04-30', price: 'Free' }]);
    expect(out.events.map((e) => [e.kids, e.times[0]])).toEqual([
      [true, { id: 'bookbug-202701211030', start: '2027-01-21 10:30', mins: 90, price: 'Free', book: 'https://www.eventbrite.co.uk/e/1?a=1&b=2' }],
      [true, { id: 'talk-202701271800', start: '2027-01-27 18:00', mins: 105, price: 'Free', badge: 'Sold out' }],
    ]);
  });
  it('council: takes its museums from the page data, tours as events and the rest as exhibitions', () => {
    const item = (slug: string, type: string[], performances: [string, string, boolean?][], more = {}) => ({ slug, title: `${slug} {"x"}`, type, ...more, performances: performances.map(([a, b, soldOut]) => ({ firstInstanceDateTime: a, lastInstanceDateTime: b, soldOut })) });
    const data = JSON.stringify([
      item('bard', ['artAndExhibitions'], [['2026-11-07T10:00:00.000Z', '2027-04-11T09:00:00.000Z']], { free: true }),
      item('tour', ['family'], [['2026-10-07T12:30:00.000Z', '2027-03-28T15:00:00.000Z'], ['2027-01-23T13:30:00.000Z', '2027-03-28T15:00:00.000Z', true]], { detailedPrice: { text: 'Tickets from £12, including fees' } }),
      item('organ', ['classic'], [['2027-01-23T19:30:00.000Z', '2027-01-23T19:30:00.000Z']]),
    ]);
    const card = (slug: string, when: string, venue: string) => `<a href="/events/${slug}"><p class="font-medium text-base">${when}</p><h3 class="x">${slug}</h3><p class="text-body">${venue}</p></a>`;
    const half = Math.floor(data.length / 2); // it comes in pieces
    const html = `${card('bard', 'From <!-- -->1 Jan 27<!-- --> until 11 Apr 27', 'City Art Centre')}${card('tour', '23 Jan 27', 'Lauriston Castle and Gardens')}${card('organ', '30 Jan 27', 'Usher Hall')}${[data.slice(0, half), data.slice(half)].map((d) => `<script>self.__next_f.push([1,${JSON.stringify(d)}])</script>`).join('')}`;
    const out = parseCouncil(html, R);
    expect(out).toMatchObject({ cards: 3, last: '2027-01-30' });
    expect(out.exhibitions).toEqual([{ title: 'bard {"x"}', venue: 'city-art-centre', from: '2026-11-07', until: '2027-04-11', details: 'https://cultureedinburgh.com/events/bard', price: 'Free' }]);
    expect(out.events).toMatchObject([{ venue: 'lauriston-castle', times: [{ id: 'tour-202701231330', start: '2027-01-23 13:30', price: 'From £12', badge: 'Sold out' }] }]);
  });
  it('Dynamic Earth: dated cards, then one time, a span or several starts', () => {
    const card = (slug: string, title: string, when: string) => `<a href="https://dynamicearth.org.uk/event/${slug}/" style="x"><span class="post_title_text">${title}</span><p class="post_sub_title first_sub_title">${when}</p></a>`;
    expect(parseDynamicList(card('galleries', 'GALLERIES', 'On Now') + card('d', 'DINO’S: WHATEVER THE WEATHER', 'Sat 23rd January') + card('e', 'Later', 'Fri 5th February'), R)).toEqual([{ url: 'https://dynamicearth.org.uk/event/d/', title: 'Dino’s: Whatever the Weather' }]);
    const times = (s: string) => parseDynamicPage(`<h1>x</h1><p>${s}</p><p>for your child</p>${json({ '@type': 'Event', offers: { price: '6', url: 'https://b.test/?a=1&#038;b=2' } })}`, 'https://dynamicearth.org.uk/event/d/', 'D', R)?.times.map((t) => [t.start.slice(11), t.mins, t.price, t.book]);
    const rest = ['£6', 'https://b.test/?a=1&b=2'];
    expect(times('Friday, January 22nd, 2027 10am-11am')).toEqual([['10:00', 60, ...rest]]);
    expect(times('Burns | Saturday 23rd January 2027 | 7pm – 9pm')).toEqual([['19:00', 120, ...rest]]);
    expect(times('Saturday, January 23rd, 2027 10am, 11.30am, 1.30pm or 3pm')).toEqual([['10:00', undefined, ...rest], ['11:30', undefined, ...rest], ['13:30', undefined, ...rest], ['15:00', undefined, ...rest]]);
    expect(times('Friday, January 22nd, 2027')).toBeUndefined();
  });
  it('Dovecot: what is there, on one date, with its time; not "selected Tuesdays", nor shows elsewhere', async () => {
    const card = (slug: string, cat: string, when: string, cost: string, title = slug, cls = 'forthcoming-event') => `<div class="grid-item-wrap ${cls}"><div data-category="${cat}"><h3 class="grid-title"><a href="/whats-on/${slug}/">${title}</a></h3><div class="grid-label dates">${when}</div><div class="grid-price price">${cost}</div></div></div>`;
    const list = card('cosprop', 'Exhibition', '18 July 2026 to 17 April 2027', 'Paid admission') + card('guildhall', 'Exhibition', '23 October 2026 to 21 March 2027', 'Guildhall Art Gallery, London') + card('tours', 'Tour', '4 August 2026 to 14 February 2027', '£7.50')
      + card('hats', 'Talk', '23 January 2027', '£15 (includes entry)') + card('bowls', 'Workshop', '24 January 2027', '£65', 'SOLD OUT Bowls') + card('old', 'Talk', '23 January 2027', '£1', 'old', 'hidden past-event');
    const page = '<p class="date">11:30 &ndash; 12:30, 23 January 2027</p><a href="https://shop.dovecotstudios.com/products/x?utm=1">Book</a>';
    const out = await SITES.dovecot(async (u) => (u.endsWith('/whats-on') ? list : page), R) as Museums;
    expect(out.exhibitions.map((e) => e.title)).toEqual(['cosprop']);
    expect(out.events.map((e) => [e.title, e.times[0]])).toEqual([
      ['hats', { id: 'hats-202701231130', start: '2027-01-23 11:30', mins: 60, book: 'https://shop.dovecotstudios.com/products/x', price: '£15' }],
      ['Bowls', { id: 'bowls-202701241130', start: '2027-01-24 11:30', mins: 60, badge: 'Sold out', price: '£65' }],
    ]);
  });
  it('Royal Scottish Academy: exhibitions on this week, not its list of other organisations\' shows', () => {
    const card = (path: string, title: string, subtitle: string, date: string) => `<a href="/${path}/"><h2 class="fp_title" data-fieldname="title">${title}</h2>${subtitle && `<span class="subtitle" data-fieldname="subtitle">${subtitle}</span>`}<span class="date">${date}</span></a>`;
    const out = parseRsa(card('exhibitions/318-rae', 'Rae', 'Charting &amp; South', '21 November 2026 - 24 January 2027') + card('exhibitions/327-stone', 'Stone', '', '28 January - 14 March 2027')
      + card('exhibitions/244-also', 'Also on view', 'in the RSA building', '5 December 2026 - 10 March 2027') + card('exhibitions/317-past', 'Past', '', '17 October - 15 November 2026') + card('events/124-class', 'Masterclass', '', '20 - 21 January 2027'), R);
    expect(out.cards).toBe(4);
    expect(out.exhibitions.map((e) => [e.title, e.from, e.until])).toEqual([['Rae: Charting & South', '2026-11-21', '2027-01-24'], ['Stone', '2027-01-28', '2027-03-14']]);
  });
  it('Fruitmarket: anything over a day long is an exhibition', () => {
    const e = (name: string, startDate: string, endDate: string, description = '') => ({ '@type': 'Event', name, url: `https://www.fruitmarket.co.uk/event/${name.length}/`, startDate, endDate, description });
    const out = parseFruitmarket(json([e('Li: &lt;i&gt;i am&lt;/i&gt;', '2026-12-11T00:00:00+00:00', '2027-01-27T23:59:59+00:00'), e('Talk', '2027-01-28T19:00:00+00:00', '2027-01-28T20:00:00+00:00', '&lt;p&gt;Free, no booking required'), e('Past', '2027-01-02T19:00:00+00:00', '2027-01-02T20:00:00+00:00')]), R);
    expect(out.exhibitions).toMatchObject([{ title: 'Li: i am', from: '2026-12-11', until: '2027-01-27' }]);
    expect(out.events.map((x) => x.times)).toEqual([[{ id: '4-202701281900', start: '2027-01-28 19:00', mins: 60, dropIn: true, price: 'Free' }]]);
  });
  it.each(['nls', 'council', 'dynamicEarth', 'dovecot', 'fruitmarket', 'rsa'])('%s fails, keeping its last good row, when its page changes', async (row) => {
    await expect(SITES[row](async () => '<h1>New site</h1>', R)).rejects.toThrow('did the page change');
  });
});

describe('on the site', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const museums: Museums = {
    events: [{ title: 'Sprogmanay', venue: 'national-museum-of-scotland', details: 'https://x.test/s', kids: true, times: [{ id: 'sprog-1', start: '2026-12-28 12:00', mins: 300, dropIn: true, price: 'Free' }] }],
    exhibitions: [{ title: 'Warriors', venue: 'national-museum-of-scotland', from: '2026-06-27', until: '2026-12-29', details: 'https://x.test/w' }],
  };
  const rows: Record<string, unknown> = { nms: museums, filmhouse: [film], dominion: [], capital: [pinocchio], traverse: [{ ...carr, times: [{ ...carr.times[0], start: '2027-01-02 19:30' }] }] };
  const get = async (path: string) => {
    const { default: worker } = await import('../src/worker');
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T09:00:00Z'));
    const DB = { prepare: () => ({ bind: (...names: string[]) => ({ all: async () => ({ results: names.filter((n) => rows[n]).map((name) => ({ name, fetched_at: '2026-12-28T04:30:00.000Z', body: JSON.stringify(rows[name]) })) }) }) }) };
    const res = await worker.fetch(new Request(`https://elfe.cc${path}`), { DB } as never, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    return { status: res.status, body: await res.text(), fetch };
  };
  it('shows films with their rating, badge and calendar button, asking no other site', async () => {
    const { body, fetch } = await get('/today/film');
    expect(body).toContain('Films today');
    expect(body).toMatch(/Whisky Galore!.*Age rating <\/span>U<\/span>.*Comedy · 1h 24m/);
    expect(body).toContain('Check with venue');
    expect(body).toMatch(/btn-cal" href="\/cal\/2026-12-28\/900014\/s1\.ics"/);
    expect(body).toContain('Updated 4 hours ago');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('shows theatre prices and "Sold out", and no end time when there is none', async () => {
    const { body } = await get('/?days=mon,tue&what=theatre');
    expect(body).toMatch(/spaces--full">Sold out/);
    expect(body).toMatch(/spaces--low">Few left/);
    expect(body).toMatch(/£15–£40 · 2h 10m/);
    const hidden = (await get('/?days=mon,tue&what=theatre&spaces=1')).body;
    expect(hidden).not.toContain('Sold out');
    const venue = (await get('/venues/traverse-theatre')).body; // opens on its own Activity, the whole week
    expect(venue).toMatch(/datetime="2027-01-02T19:30:00\.000Z">19:30<\/time><\/div>/);
    expect(venue).toContain('1 performance, between 19:30 and 19:30');
    expect(venue).toContain('PerformingArtsTheater');
  });
  it('shows museum events as sessions and exhibitions as "On now", each under its own button', async () => {
    const events = (await get('/today/event')).body;
    expect(events).toMatch(/Sprogmanay[\s\S]*Drop in/);
    expect(events).not.toContain('Warriors');
    const shows = (await get('/today/exhibition')).body;
    expect(shows).toMatch(/On now[\s\S]*Warriors[\s\S]*until 29 Dec 2026/);
    expect(shows).not.toContain('Sprogmanay');
    expect(shows).not.toContain('data-count'); // not "0 sessions"
    expect((await get('/?days=wed&what=exhibition')).body).not.toContain('Warriors'); // over by then
    const museum = (await get('/venues/national-museum-of-scotland')).body; // opens on both
    expect(museum).toMatch(/Warriors[\s\S]*Sprogmanay/);
    expect(museum).toContain('"@type":"Museum"');
  });
  it('shows family museum events under Kids, and no museum under All', async () => {
    expect((await get('/today/kids')).body).toContain('Sprogmanay');
    expect((await get('/today')).body).not.toMatch(/Sprogmanay|Warriors/);
  });
  it('adds one to a calendar, and leaves them all out of "All"', async () => {
    const ics = await get('/cal/2026-12-28/900014/s1.ics');
    expect(ics.status).toBe(200);
    expect(ics.body).toContain('DTEND:20261228T171400Z');
    expect((await get('/today')).body).not.toContain('Whisky Galore!');
  });
});
