import { describe, it, expect, vi, afterEach } from 'vitest';
import { ageOf, clock, datedFrom, dateRange, minutes, parseCapital, parseFilm, parseTraverse, parseTraverseList, prices, rowSql, SITES, text } from '../scripts/stage';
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
    expect(['STRICTLY 14+ Do not', '3+ and their families', 'Suitable for all ages', 'TBC'].map(ageOf)).toEqual(['14+', '3+', 'All ages', undefined]);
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

it('rowSql escapes quotes, so a title can\'t end the statement', () => {
  const sql = rowSql('filmhouse', [{ title: "It's'); DROP TABLE daily;--", venue: 'filmhouse', details: '', times: [] }], new Date('2026-12-28T05:00:00Z'));
  expect(sql).toContain("It''s''); DROP TABLE daily;--");
  expect(sql.replace(/''/g, '').match(/'/g)).toHaveLength(6); // three strings, none cut short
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
    expect(names(['film'])).toEqual(['Filmhouse', 'Dominion Cinema']);
    expect(names(['theatre'])).toEqual(['Capital Theatres', 'Traverse Theatre']);
    expect(names([])).not.toContain('Filmhouse');
    expect(names([])).toHaveLength(PROVIDERS.length - 4);
    expect(['filmhouse', 'kings-theatre', 'braid-hills-golf-course', 'oriam', 'warrender-swim-centre'].map((s) => onlyFor(venueBySlug(s)!))).toEqual(['film', 'theatre', 'golf', undefined, undefined]);
  });
});

describe('on the site', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const rows: Record<string, Show[]> = { filmhouse: [film], dominion: [], capital: [pinocchio], traverse: [{ ...carr, times: [{ ...carr.times[0], start: '2027-01-02 19:30' }] }] };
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
  it('adds one to a calendar, and leaves them all out of "All"', async () => {
    const ics = await get('/cal/2026-12-28/900014/s1.ics');
    expect(ics.status).toBe(200);
    expect(ics.body).toContain('DTEND:20261228T171400Z');
    expect((await get('/today')).body).not.toContain('Whisky Galore!');
  });
});
