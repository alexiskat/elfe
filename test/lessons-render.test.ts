import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import { BOOK_URL, COACHING, normaliseLessons, SPORTS, type Lesson } from '../src/coaching';
import { parseLessonView } from '../src/lessons';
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
    expect(p).toContain('come from Edinburgh Leisure&#39;s coaching booking system.');
    expect(p).not.toContain('public timetable');
  });
  it('the form works without JS and carries every filter', () => {
    expect(p).toContain('<form class="filters" action="/lessons" method="get" data-filters data-frag="/_frag/lessons"');
    expect(count(p, 'name="sport"')).toBe(13);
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
  it('has the Save filters control, saving under its own key', () => {
    expect(p).toContain('data-saved-key="elfe.saved.lessons" data-saved-always="sport"');
    expect(p).toMatch(/<div class="saved" data-saved hidden>[\s\S]*Save filters[\s\S]*data-forget hidden>Reset saved</);
  });
});

describe('several sports', () => {
  it('up to 3: the rest are disabled with a visible hint', () => {
    const one = page();
    expect(one).toContain('id="sport-limit" data-sport-limit hidden>');
    expect(one).not.toContain(' disabled>');
    const three = page('sport=swimming,tennis,judo,dance');
    expect(count(three, 'name="sport" value="judo" disabled')).toBe(1); // capped at 3, in the chips' order
    expect(count(three, ' disabled>')).toBe(10);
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
  it('Book goes to their login page; About to the sport page', () => {
    const c = String(lessonCard(mk({ sport: 'swimming', age: 'junior' })));
    expect(c).toContain(`<a class="btn-book" href="${BOOK_URL}" target="_blank" rel="noopener">Book `);
    expect(c).toContain(`href="${COACHING}swimming-for-children/" target="_blank" rel="noopener">About these classes</a>`);
    expect(String(lessonCard(mk({ sport: 'swimming', age: 'adult' })))).toContain(`${COACHING}adult-swim-classes/`);
  });
  it('links elfe venues only', () => {
    expect(String(lessonCard(mk({ venue: 'Royal Commonwealth Pool', venueSlug: 'royal-commonwealth-pool' })))).toContain('<a href="/venues/royal-commonwealth-pool">Royal Commonwealth Pool</a>');
    expect(String(lessonCard(mk({ venue: 'Tumbles At Portobello', venueSlug: null })))).toContain('<span class="card__venue">Tumbles At Portobello</span>');
  });
  it('tags the age group and ASN classes', () => {
    expect(String(lessonCard(mk({ age: 'under5', asn: false })))).toContain('<span class="card__room">Under 5s</span>');
    expect(String(lessonCard(mk({ age: 'junior', asn: true })))).toContain('Juniors · <abbr title="For children with additional support needs">ASN</abbr>');
  });
  it('spaces: count, full with a waiting list, or unknown', () => {
    expect(String(lessonSpaces(5))).toBe('<p class="spaces spaces--ok">5 spaces</p>');
    expect(String(lessonSpaces(1))).toBe('<p class="spaces spaces--low">1 space</p>');
    expect(String(lessonSpaces(0))).toBe('<p class="spaces spaces--full">Full – waiting list</p>');
    expect(String(lessonSpaces(-2))).toBe('<p class="spaces spaces--full">Full – waiting list</p>');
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
    expect(e).toContain('No classes match');
    expect(e).toContain('<a href="/lessons?sport=netball&amp;days=mon,tue,wed,thu,fri,sat,sun">see every day</a>');
    expect(results(`from=23&${ALL}`)).not.toContain('see every day');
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

  it('keeps the page under 700 KB (it was 2.3 MB uncapped)', () => {
    expect(p.length).toBeLessThan(700 * 1024);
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
