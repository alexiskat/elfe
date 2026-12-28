import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import { BOOK_URL, COACHING, normaliseLessons, SPORTS, type Lesson } from '../src/coaching';
import { lessonRun, londonClock, nextRun, parseLessonView } from '../src/lessons';
import { lessonGoogleUrl, lessonIcs } from '../src/ics';
import { lessonCard, lessonSpaces, lessonsPage, lessonsResults, MAX_ROWS, sportIcon, type LessonsResult } from '../src/render/lessons';
import { icons } from '../src/icons';
import worker from '../src/worker';
import type { Env } from '../src/types';
import fixture from './fixtures/coaching.json';

const now = new Date('2026-12-17T12:00:00Z'); // a Thursday
const ALL = 'days=mon,tue,wed,thu,fri,sat,sun';
const data = { ...normaliseLessons(fixture, '2026-12-17T11:48:00Z'), stale: false };
const view = (q: string) => parseLessonView(new URLSearchParams(q), now);
const page = (q = '', d: LessonsResult = data) => lessonsPage({ view: view(q), data: d, now, noindex: q !== '' });
const results = (q = '') => String(lessonsResults({ view: view(q), data, now }));
const count = (s: string, needle: string) => s.split(needle).length - 1;
const swim = data.lessons.filter((l) => l.sport === 'swimming');
const mk = (o: Partial<Lesson>): Lesson => ({ ...data.lessons[0], ...o });

describe('lessons page', () => {
  const p = page();
  it("opens on today's weekday, and says so", () => {
    expect(count(p, '<li class="card"')).toBe(swim.filter((l) => l.day === 4).length);
    expect(p).toContain('<h1 class="page-title">Swimming lessons on Thursdays</h1>');
    expect(p).toContain('<input type="checkbox" name="days" value="thu" data-today checked>');
    expect(p).toContain('<a href="/lessons" aria-current="page">Lessons &amp; coaching</a>');
  });
  it('every day: one section per weekday, Monday first', () => {
    const w = page(ALL);
    expect(count(w, '<li class="card"')).toBe(swim.length);
    expect(w).toContain('<h1 class="page-title">Swimming lessons every day</h1>');
    expect(w.indexOf('<h2>Monday</h2>')).toBeLessThan(w.indexOf('<h2>Saturday</h2>'));
    expect(w).toContain('data-every-day aria-current="true">All week</a>');
    expect(page('days=mon,sat')).toContain('Swimming lessons on Mon &amp; Sat</h1>');
  });
  it('has an SEO title and description, indexable without a query', () => {
    expect(p).toContain('<title>Swimming lessons and coaching classes in Edinburgh | elfe</title>');
    expect(p).toContain('<link rel="canonical" href="https://elfe.cc/lessons">');
    expect(p).not.toContain('noindex');
    expect(p).not.toMatch(/unofficial/i);
    expect(page('sport=tennis')).toContain('<meta name="robots" content="noindex">');
  });
  it('term dates, price at booking, freshness, and where the data comes from', () => {
    expect(p).toContain('Classes run weekly through the term. This term: Mon 19 Oct – Sun 20 Dec 2026. Next term: Mon 4 Jan – Sun 4 Apr 2027. Price shown when you book.');
    expect(p).toContain('<p class="status" data-status>Updated 12 min ago</p>');
    expect(p).toContain('come from Edinburgh Leisure&#39;s and Midlothian Council&#39;s booking systems.');
    expect(p).not.toContain('public timetable');
  });
  it('the form works without JS and carries every filter', () => {
    expect(p).toContain('<form class="filters" action="/lessons" method="get" data-filters data-frag="/_frag/lessons"');
    expect(count(p, 'name="sport"')).toBe(14);
    expect(p).toMatch(/<input type="checkbox" name="sport" value="swimming" checked><span><svg class="icon"/);
    expect(count(p, 'name="days"')).toBe(7);
    for (const n of ['age', 'level', 'venue', 'from', 'to', 'spaces']) expect(p).toContain(`name="${n}"`);
  });
  it('the ticked sports\' levels are offered, grouped by sport when there are several', () => {
    const t = page('sport=tennis');
    expect(t).toContain('value="tennis-red-meadows"');
    expect(t.split('<template')[0]).not.toContain('value="swim-skills-1"');
    const two = page('sport=swimming,tennis').split('<template')[0];
    expect(two).toContain('value="swim-skills-1"');
    expect(two).toContain('value="tennis-red-meadows"');
    expect(two).toMatch(/<p class="levels__sport"><svg[^]*?<\/svg>Swimming<\/p>/);
  });
  it('applies the filters and lists them', () => {
    const sat = page('days=sat&spaces=1');
    expect(sat).toContain('<h1 class="page-title">Swimming lessons on Saturdays</h1>');
    expect(sat).toContain('<span class="tag">Has spaces</span>');
    expect(sat).toContain('<a class="link-details" href="/lessons" data-clear>Clear filters</a>');
    expect(count(sat, '<li class="card"')).toBe(swim.filter((l) => l.day === 6 && (l.spaces === null || l.spaces > 0)).length);
  });
  it('has the Save view control, saving under its own key', () => {
    expect(p).toContain('data-saved-key="elfe.saved.lessons" data-saved-always="sport"');
    expect(p).toMatch(/<div class="saved" data-saved hidden>[\s\S]*Save view[\s\S]*data-forget aria-label="Reset filters and forget the saved view" hidden>Reset</);
  });
  it('days come first, then sports, then one filter bar with Has spaces as a switch', () => {
    const form = p.slice(p.indexOf('<form'), p.indexOf('</form>'));
    expect(form.indexOf('pills--days')).toBeLessThan(form.indexOf('pills--sports'));
    expect(form.indexOf('pills--sports')).toBeLessThan(form.indexOf('<div class="filterbar">'));
    expect(form).toContain('<input type="checkbox" role="switch" name="spaces" value="1">');
    expect(form).toContain('placeholder="Filter classes, venues, levels…"');
    expect(form).toContain('<span>Thu<span class="chip__date"> (today)</span></span>');
  });
  it('sports sit in one rail with a "+N more" pill that app.js reveals', () => {
    expect(p).toMatch(/<div class="rail" data-rail><fieldset class="pills pills--sports" id="sports">[\s\S]*<\/fieldset><button type="button" class="chip rail__more" data-rail-more aria-controls="sports" aria-expanded="false" hidden>/);
    // .chip sets display, which would beat the hidden attribute: no-JS visitors would get an empty pill
    const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string, e: string): string } } }).process.getBuiltinModule('node:fs');
    expect(fs.readFileSync('public/app.css', 'utf8')).toContain('.rail__more[hidden] { display: none; }');
  });
});

describe('several sports', () => {
  it('up to 3: the rest are disabled with a visible hint', () => {
    const one = page();
    expect(one).toContain('id="sport-limit" data-sport-limit hidden>');
    expect(one).not.toContain(' disabled>');
    const three = page('sport=swimming,tennis,judo,dance');
    expect(count(three, 'name="sport" value="judo" disabled')).toBe(1); // capped at 3, in the chips' order
    expect(count(three, ' disabled>')).toBe(11);
    expect(three).toContain('<p class="hint" id="sport-limit" data-sport-limit>Up to 3 sports at once.');
    expect(three).toContain('Swimming, Tennis &amp; Dance classes on Thursdays</h1>');
  });
  it('each row names its sport when several are mixed, not for one', () => {
    const mixed = results(`sport=swimming,tennis&${ALL}`);
    expect(count(mixed, '<span class="kind kind--sport" data-sport="')).toBe(count(mixed, '<li class="card"'));
    expect(count(mixed, '<li class="card" data-kind="')).toBe(count(mixed, '<li class="card"')); // every row carries its sport colour
    expect(mixed).toContain(`<span class="kind kind--sport" data-sport="tennis">${icons.tennisBall}Tennis</span>`);
    expect(results(ALL)).not.toContain('kind--sport');
  });
});

describe('icons', () => {
  it('every sport has its own icon; a new one gets the fallback', () => {
    const svgs = SPORTS.map((s) => String(sportIcon(s.slug)));
    expect(new Set(svgs).size).toBe(SPORTS.length);
    expect(svgs.every((s) => s.startsWith('<svg class="icon"') && s.includes('aria-hidden="true"'))).toBe(true);
    expect(String(sportIcon('curling'))).toBe(icons.medal);
    expect(svgs).not.toContain(icons.medal);
  });
});

describe('rows', () => {
  it('Book goes to their login page; an outlined Details to the sport page', () => {
    const c = String(lessonCard(mk({ sport: 'swimming', age: 'junior', spaces: 4 })));
    expect(c).toContain(`<a class="btn-book" href="${BOOK_URL}" target="_blank" rel="noopener">Book <svg`);
    expect(c).toContain(`<a class="btn-outline" href="${COACHING}swimming-for-children/" target="_blank" rel="noopener" aria-label="Details: about Swimming classes">Details</a>`);
    expect(c).not.toContain('About these classes</a>');
    expect(String(lessonCard(mk({ sport: 'swimming', age: 'adult' })))).toContain(`${COACHING}adult-swim-classes/`);
  });
  it('a full class offers Join waitlist (outlined, same login page) instead of Book; unknown spaces can still Book', () => {
    const full = String(lessonCard(mk({ spaces: 0 })));
    expect(full).toMatch(new RegExp(`<a class="btn-outline btn-waitlist" href="${BOOK_URL}" target="_blank" rel="noopener"><svg[^]*?</svg>Join waitlist</a>`));
    expect(full).not.toContain('class="btn-book"');
    expect(String(lessonCard(mk({ spaces: -2 })))).toContain('Join waitlist');
    expect(String(lessonCard(mk({ spaces: null })))).toContain('class="btn-book"');
  });
  it('a calendar button when the class has a date left this term or next; none past the known terms', () => {
    const l = mk({ id: 7207, name: 'Swim Skills 1+', day: 2, start: '15:30' });
    expect(String(lessonCard(l, false, londonClock(new Date('2026-12-17T12:00:00Z'))))).toContain('<a class="btn-cal" href="/cal/lesson/7207.ics" data-kinds="google,ics" aria-label="Add Swim Skills 1+, Tuesdays at 15:30, to your calendar"');
    expect(String(lessonCard(l, false, londonClock(new Date('2027-07-01T12:00:00Z'))))).not.toContain('btn-cal');
    expect(String(lessonCard(l))).not.toContain('btn-cal');
  });
  it('rows sit under Morning / Afternoon / Evening dividers', () => {
    const w = results(ALL);
    expect(w).toContain('<li class="cards__period" data-period="morning">Morning</li>');
    const rows = [...w.matchAll(/data-start="(\d\d:\d\d)"[^>]*data-period="(\w+)"/g)];
    expect(rows.length).toBe(swim.length);
    for (const [, start, period] of rows) expect(period).toBe(start < '12:00' ? 'morning' : start < '17:00' ? 'afternoon' : 'evening');
  });
  it('links elfe venues only', () => {
    expect(String(lessonCard(mk({ venue: 'Royal Commonwealth Pool', venueSlug: 'royal-commonwealth-pool' })))).toContain('<a href="/venues/royal-commonwealth-pool">Royal Commonwealth Pool</a>');
    expect(String(lessonCard(mk({ venue: 'Tumbles At Portobello', venueSlug: null })))).toContain('<span class="card__venue">Tumbles At Portobello</span>');
  });
  it('shows the venue\'s bus routes, and none for a centre elfe has no routes for', () => {
    expect(String(lessonCard(mk({ venue: 'Warrender Swim Centre', venueSlug: 'warrender-swim-centre' })))).toContain('<span class="bus"><span class="visually-hidden">Buses </span><b>5</b><b>9</b><b>24</b></span></div>');
    expect(String(lessonCard(mk({ venue: 'Tumbles At Portobello', venueSlug: null })))).not.toContain('class="bus"');
  });
  it('groups the venue dropdown by area, lessons-only centres included', () => {
    const w = page(ALL);
    const opts = w.slice(w.indexOf('data-venue-label'), w.indexOf('</details>', w.indexOf('data-venue-label'))); // not the levels list
    const groups = [...opts.matchAll(/<p class="venue-area">([^<]+)<\/p>/g)].map((m) => m[1]);
    expect(groups.length).toBeGreaterThan(1);
    expect(opts).toContain('data-venue-find hidden');
    expect(groups).not.toContain('Other'); // every centre in the fixture has an area
    expect(opts.indexOf('Portobello &amp; East')).toBeLessThan(opts.indexOf('value="tumbles-at-portobello"') >>> 0);
  });
  it('tags the age group and ASN classes', () => {
    expect(String(lessonCard(mk({ age: 'under5', asn: false })))).toContain('<span class="card__room">Under 5s</span>');
    expect(String(lessonCard(mk({ age: 'junior', asn: true })))).toContain('Juniors · <abbr title="For children with additional support needs">ASN</abbr>');
  });
  it('spaces: count, full with a waiting list, or unknown', () => {
    expect(String(lessonSpaces(5))).toBe('<p class="spaces spaces--ok">5 spaces left</p>');
    expect(String(lessonSpaces(4))).toBe('<p class="spaces spaces--ok">4 spaces left</p>');
    expect(String(lessonSpaces(3))).toBe('<p class="spaces spaces--low">3 spaces left</p>');
    expect(String(lessonSpaces(1))).toBe('<p class="spaces spaces--low">1 space left</p>');
    expect(String(lessonSpaces(0))).toBe('<p class="spaces spaces--full">Waitlist</p>');
    expect(String(lessonSpaces(-2))).toBe('<p class="spaces spaces--full">Waitlist</p>');
    expect(String(lessonSpaces(null))).toBe('<p class="spaces spaces--drop">Spaces unknown</p>');
  });
  it('escapes class names', () => {
    const c = String(lessonCard(mk({ name: '<script>x</script>' })));
    expect(c).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(c).not.toContain('<script>x');
  });
  it('never shows teacher names', () => {
    const all = page(ALL);
    for (const t of Object.values(fixture.teachers as Record<string, unknown>)) if (typeof t === 'string' && t.length > 3) expect(all).not.toContain(t);
  });
});

describe('states', () => {
  it('stale: a banner, rows still shown', () => {
    const s = page('', { ...data, stale: true });
    expect(s).toContain("Couldn't reach Edinburgh Leisure's class booking system");
    expect(count(s, '<li class="card"')).toBeGreaterThan(0);
  });
  it('down: a friendly message linking their coaching page', () => {
    const d = page('', null);
    expect(d).toContain('empty--down');
    expect(d).toContain(`<a class="chip" href="${COACHING}">See their coaching page →</a>`);
    expect(d).not.toContain('<li class="card"');
  });
  it('nothing matches: says so and offers every day', () => {
    const e = results('sport=netball&days=mon');
    expect(e).toContain('Nae classes match');
    expect(e).toContain('<a href="/lessons?sport=netball&amp;days=mon,tue,wed,thu,fri,sat,sun">see every day</a>');
    expect(results(`from=23&${ALL}`)).not.toContain('see every day');
  });
});

describe('lesson calendar: weekly to the end of term', () => {
  it('nextRun: the next date in a known term, and that term ends the repeat', () => {
    expect(nextRun(4, '2026-12-17')).toEqual({ date: '2026-12-17', until: '2026-12-20' }); // Thursday: today
    expect(nextRun(2, '2026-12-17')).toEqual({ date: '2027-01-05', until: '2027-04-04' }); // Tuesday: this term has none left
    expect(nextRun(0, '2026-12-17')).toEqual({ date: '2026-12-20', until: '2026-12-20' }); // Sunday: the last day of term
    expect(nextRun(1, '2026-10-13')).toEqual({ date: '2026-10-19', until: '2026-12-20' }); // the half-term break
    expect(nextRun(1, '2027-06-28')).toBeNull(); // past the known terms: no open-ended repeat
  });
  it("a class that's already over today starts next week, so the series never begins in the past", () => {
    expect(nextRun(4, '2026-12-17', true)).toEqual({ date: '2027-01-07', until: '2027-04-04' }); // this term has no Thursday left
    const at = (iso: string) => londonClock(new Date(iso)); // 2026-12-17 is a Thursday; London is on GMT in December
    expect(lessonRun({ day: 4, end: '09:50' }, at('2026-12-17T12:00:00Z'))?.date).toBe('2027-01-07');
    expect(lessonRun({ day: 4, end: '18:00' }, at('2026-12-17T12:00:00Z'))?.date).toBe('2026-12-17');
    expect(lessonRun({ day: 4, end: '12:00' }, at('2026-12-17T12:00:00Z'))?.date).toBe('2027-01-07'); // ends exactly now
  });
  const l = mk({ id: 7207, name: 'Swim Skills 1+', day: 2, start: '15:30', end: '16:00' });
  const run = { date: '2027-01-05', until: '2027-04-04' };
  const ics = lessonIcs(l, run, undefined, now);
  it('repeats weekly until the term ends, in Edinburgh time', () => {
    expect(ics).toContain('\r\nDTSTART;TZID=Europe/London:20270105T153000\r\n');
    expect(ics).toContain('\r\nDTEND;TZID=Europe/London:20270105T160000\r\n');
    expect(ics).toContain('\r\nRRULE:FREQ=WEEKLY;UNTIL=20270404T235959Z\r\n');
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/London\r\n');
    expect(ics).toContain('\r\nSUMMARY:Swim Skills 1+\r\n');
    expect(ics).toContain('\r\nUID:lesson-7207-20270105@elfe.cc\r\n');
    expect(ics.split('\r\n').every((line) => line.length <= 75)).toBe(true);
  });
  it('the Google link repeats too', () => {
    const u = new URL(lessonGoogleUrl(l, run));
    expect(u.searchParams.get('dates')).toBe('20270105T153000/20270105T160000');
    expect(u.searchParams.get('ctz')).toBe('Europe/London');
    expect(u.searchParams.get('recur')).toBe('RRULE:FREQ=WEEKLY;UNTIL=20270404T235959Z');
  });
  it('never carries teacher data', () => {
    const all = data.lessons.map((x) => lessonIcs(x, run, undefined, now) + lessonGoogleUrl(x, run)).join('');
    expect(all).not.toMatch(/teacher/i);
    for (const t of Object.values(fixture.teachers as Record<string, unknown>)) if (typeof t === 'string' && t.length > 3) expect(all).not.toContain(t);
  });
});

describe('worker routes', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const get = (path: string) => worker.fetch(new Request('https://elfe.cc' + path), {} as Env, ctx);
  let calls = 0;
  beforeEach(() => {
    calls = 0;
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', { default: {
      match: async (k: string) => { calls++; return store.get(String(k))?.clone(); },
      put: async (k: string, r: Response) => { calls++; store.set(String(k), r.clone()); },
    } });
    vi.stubGlobal('fetch', vi.fn(async () => { calls++; return new Response(JSON.stringify(fixture)); }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("/lessons: 200, today's rows, within 3 subrequests", async () => {
    const res = await get('/lessons');
    expect(res.status).toBe(200);
    expect(count(await res.text(), '<li class="card"')).toBe(swim.filter((l) => l.day === 4).length);
    expect(calls).toBeLessThanOrEqual(3);
  });
  it('/_frag/lessons: the results alone, noindex, within 3 subrequests', async () => {
    const res = await get('/_frag/lessons?sport=gymnastics,tennis');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const body = await res.text();
    expect(body.startsWith('<div id="results-area">')).toBe(true);
    expect(body).not.toContain('<html');
    expect(body).toContain('Gymnastics &amp; Tennis classes on Thursdays</h1>');
    expect(body).toContain('<template data-levels data-sport="gymnastics,tennis">');
    expect(calls).toBeLessThanOrEqual(3);
  });
  it('/cal/lesson/{id}.ics and /google: a weekly event, within 3 subrequests; unknown ids 404', async () => {
    const l = swim[0];
    const res = await get(`/cal/lesson/${l.id}.ics`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const body = await res.text();
    expect(body).toContain(`RRULE:FREQ=WEEKLY;UNTIL=${nextRun(l.day, '2026-12-17')!.until.replace(/-/g, '')}T235959Z`);
    expect(calls).toBeLessThanOrEqual(3);
    const g = await get(`/cal/lesson/${l.id}/google`);
    expect(g.status).toBe(302);
    expect(g.headers.get('location')).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?.*recur=RRULE/);
    expect((await get('/cal/lesson/999999999.ics')).status).toBe(404);
    expect((await get('/cal/lesson/999999999/google')).status).toBe(404);
    expect((await get('/cal/lesson/abc.ics')).status).toBe(404);
    expect((await get(`/cal/lesson/${l.id}/outlook`)).status).toBe(404); // Outlook links can't repeat: not offered
  });
  it("/cal/lesson: a class already over today starts next week; one with no term left is a 404", async () => {
    vi.setSystemTime(new Date('2026-12-17T23:00:00Z')); // Thursday night: every Thursday class is over
    const over = data.lessons.find((x) => x.day === 4)!;
    expect(over).toBeDefined();
    expect(await (await get(`/cal/lesson/${over.id}.ics`)).text()).toContain(`DTSTART;TZID=Europe/London:20270107T${over.start.replace(':', '')}00`);
    vi.setSystemTime(new Date('2027-07-01T12:00:00Z')); // after the last known term
    expect((await get(`/cal/lesson/${over.id}.ics`)).status).toBe(404);
    expect((await get(`/cal/lesson/${over.id}/google`)).status).toBe(404);
  });
  it('their system down and nothing cached: still a page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
    const res = await get('/lessons');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('empty--down');
  });
  it('/lessons is in the sitemap; the Swim timetable points to it', async () => {
    expect(await (await get('/sitemap.xml')).text()).toContain('<loc>https://elfe.cc/lessons</loc>');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ date: '2026-12-17', slots: [] }))));
    expect(await (await get('/')).text()).toContain('<a class="lessons-link" href="/lessons">Looking for swimming lessons? →</a>');
    expect(await (await get('/today/kids')).text()).toContain('class="lessons-link"');
    expect(await (await get('/today/gym')).text()).not.toContain('class="lessons-link"');
  });
});

describe('the widest view stays a reasonable page', () => {
  // as many classes as their real list (1,465), spread over the week and the three biggest sports
  const sports = ['swimming', 'gymnastics', 'tennis'];
  const big = { ...data, lessons: Array.from({ length: 1465 }, (_, i) => mk({ id: 100000 + i, sport: sports[i % 3], day: [1, 2, 3, 4, 5, 6, 0][Math.floor(i / 210)], start: `${String(9 + (i % 10)).padStart(2, '0')}:00` })) };
  const wide = `sport=swimming,gymnastics,tennis&${ALL}`;
  const p = lessonsPage({ view: view(wide), data: big, now, noindex: true });

  it(`renders at most ${MAX_ROWS} rows and says how many match and which days are shown`, () => {
    expect(count(p, '<li class="card"')).toBe(MAX_ROWS);
    expect(p).toContain('1,465 classes match, showing the first 300 (Monday to Tuesday). Pick fewer days, a venue or a level to see the rest.');
  });

  it('keeps the page under 900 KB, and under 80 KB compressed as it\'s sent (it was 2.3 MB uncapped)', async () => {
    expect(p.length).toBeLessThan(900 * 1024);
    const gz = await new Response(new Blob([p]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    expect(gz.byteLength).toBeLessThan(80 * 1024);
  });

  it('a view under the limit gets no note', () => {
    expect(page(ALL)).not.toContain('showing the first');
  });
});

describe('between terms', () => {
  it('says no classes are listed, not that their system is down', () => {
    const p = lessonsPage({ view: view(''), data: { fetchedAt: now.toISOString(), lessons: [], stale: false }, now, noindex: false });
    expect(p).toContain('empty--break');
    expect(p).toContain("Edinburgh Leisure isn't listing any coaching classes right now"); // literal template text isn't escaped
    expect(p).not.toContain('empty--down');
  });
});
