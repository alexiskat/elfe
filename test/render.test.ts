import { venueBySlug } from '../src/venues';
import { it, expect, describe } from 'vitest';
import { windowPage } from '../src/render/pages';
import { html, raw } from '../src/html';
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

describe('windowPage', () => {
  const swimToday = windowPage({ window: 'today', chip: 'swim', days: [day(all)], now });

  it('has the heading, title, canonical and language', () => {
    expect(swimToday).toMatch(/<h1[^>]*>Swimming today<\/h1>/);
    expect(swimToday).toContain('<title>Swimming today in Edinburgh: times and spaces | elfe</title>');
    expect(swimToday).toContain('<link rel="canonical" href="https://elfe.cc/">');
    expect(swimToday).toContain('<html lang="en-GB" data-theme="dark">');
  });

  it('server-renders every matching session, no script needed', () => {
    const pool = all.filter((s) => s.cats.includes('pool'));
    expect(count(swimToday, '<li class="card"')).toBe(pool.length);
    expect(swimToday.split('</main>')[0]).not.toContain('<script src');
  });

  it('cards carry time and venue data for the phone', () => {
    expect(swimToday).toMatch(/<time datetime="2026-12-16T\d\d:\d\d:00\.000Z">/);
    expect(swimToday).toContain('data-venue="3272"');
    expect(swimToday).toMatch(/data-lat="55\.939\d*" data-lng="-3\.173\d*"/);
  });

  it('each card exposes the table columns for the computer view', () => {
    const p = windowPage({ window: 'today', days: [day([mk({ id: '1', room: 'Main Pool' })])], now });
    expect(p).toContain('<li class="cards__head"><span data-sort="time">Time</span><span data-sort="title">Activity</span><span data-sort="venue">Venue</span><span data-sort="room">Room</span><span data-sort="spaces">Spaces</span><span></span></li>');
    expect(p).toMatch(/<span class="card__venue"><a href="\/venues\/royal-commonwealth-pool">Royal Commonwealth Pool<\/a><span class="dist"><\/span><\/span><span class="sep"> · <\/span><span class="card__room">Main Pool<\/span>/);
  });
  it('a card without a room keeps an empty room column and no separator', () => {
    const p = windowPage({ window: 'today', days: [day([mk({ id: '1', room: '' })])], now });
    expect(p).toContain('<span class="card__room"></span>');
    expect(p).not.toContain('class="sep"');
  });
  it('an unknown venue shows its name and no coordinates', () => {
    const p = windowPage({ window: 'today', days: [day([mk({ id: 'u', venueId: 99999, venueName: 'Somewhere New' })])], now });
    expect(p).toContain('Somewhere New');
    expect(p).toContain('data-venue="99999"');
    expect(p).toMatch(/<li class="card" data-venue="99999" data-start/); // no data-lat/lng on the card
  });

  it('labels spaces', () => {
    const p = windowPage({ window: 'today', days: [day([
      mk({ id: '1', spaces: 12 }), mk({ id: '2', spaces: 1 }), mk({ id: '3', spaces: 0, book: undefined }), mk({ id: '4', spaces: null }),
    ])], now });
    expect(p).toContain('<p class="spaces spaces--ok">12 spaces left</p>');
    expect(p).toContain('<p class="spaces spaces--ok">1 space left</p>');
    expect(p).toContain('<p class="spaces spaces--full">Full</p>');
    expect(p).toContain('<p class="spaces spaces--drop">Drop in</p>');
  });

  it('book button only when there is a booking link; details always', () => {
    const p = windowPage({ window: 'today', days: [day([mk({ id: '1', book: 'https://book.example/x' }), mk({ id: '2', book: undefined })])], now });
    expect(count(p, 'class="btn-book" href="https://book.example/x" target="_blank" rel="noopener"')).toBe(1);
    expect(count(p, 'class="btn-book"')).toBe(1);
    expect(count(p, 'class="link-details"')).toBe(2);
  });

  it('day chips keep the category; category chips keep the day', () => {
    expect(swimToday).toContain('href="/" aria-current="page"'); // today + swim is the home page
    expect(swimToday).toContain('href="/tomorrow/swim"');
    expect(swimToday).toContain('href="/weekend/swim"');
    expect(swimToday).toContain('href="/today/fitness"');
    expect(swimToday).toContain('href="/today">All<');
  });

  it('today, all categories lives at /today', () => {
    const p = windowPage({ window: 'today', days: [day(all)], now });
    expect(p).toMatch(/<h1[^>]*>What&#39;s on today<\/h1>/);
    expect(p).toContain('<link rel="canonical" href="https://elfe.cc/today">');
    expect(p).toContain('href="/today" aria-current="page">All<');
  });

  it('home page is today + swimming', () => {
    const home = windowPage({ window: 'today', chip: 'swim', days: [day(all)], now });
    expect(home).toContain('<link rel="canonical" href="https://elfe.cc/">');
  });

  describe('venue filter', () => {
    const rcp = venueBySlug('royal-commonwealth-pool')!;
    const p = windowPage({ window: 'tomorrow', chip: 'swim', venue: rcp, days: [day(all)], now });
    it('has a venue picker that works without JS', () => {
      expect(p).toContain('<form class="venue-pick" action="/tomorrow/swim" method="get">');
      expect(p).toMatch(/<option value="royal-commonwealth-pool" data-lat="[-\d.]+" data-lng="[-\d.]+" selected>Royal Commonwealth Pool<\/option>/);
      expect(p).toContain('<option value="">All venues</option>');
      expect(p).toContain('<noscript><button class="chip" type="submit">Go</button></noscript>');
      expect(p).toContain('data-near-me hidden');
    });
    it('chips keep the venue', () => {
      expect(p).toContain('href="/tomorrow/fitness?venue=royal-commonwealth-pool"');
      expect(p).toContain('href="/tomorrow?venue=royal-commonwealth-pool">All<');
      expect(p).toContain('href="/?venue=royal-commonwealth-pool"');
    });
    it('names the venue in the heading and title', () => {
      expect(p).toMatch(/<h1[^>]*>Swimming tomorrow at Royal Commonwealth Pool<\/h1>/);
      expect(p).toContain('<title>Swimming tomorrow at Royal Commonwealth Pool');
    });
    it('More filters carries the venue', () => {
      expect(p).toContain('href="/find?days=thu&amp;what=swim&amp;v=3272"');
    });
  });

  it('empty today points to tomorrow', () => {
    const late = new Date('2026-12-16T23:59:00Z');
    const p = windowPage({ window: 'today', days: [day(all)], now: late });
    expect(p).toContain('class="empty"');
    expect(p).toContain("Nothing left today. Even the pool&#39;s gone home.");
    expect(p).toContain('href="/tomorrow"');
  });

  it('weekend groups by day', () => {
    const sat = day([mk({ id: 's', start: '2026-12-19T10:00:00.000Z' })], { date: '2026-12-19' });
    const sun = day([mk({ id: 'u', start: '2026-12-20T10:00:00.000Z' })], { date: '2026-12-20' });
    const p = windowPage({ window: 'weekend', days: [sat, sun], now });
    expect(p).toMatch(/<h2[^>]*>Sat 19 Dec<\/h2>[\s\S]*<h2[^>]*>Sun 20 Dec<\/h2>/);
  });

  it('names stale venues in a banner', () => {
    const p = windowPage({ window: 'today', days: [day(all, { staleVenues: [3272] })], now });
    expect(p).toMatch(/class="banner"[^>]*>[^<]*Royal Commonwealth Pool/);
  });

  it('defaults to dark with a remembered light option', () => {
    const head = swimToday.split('</head>')[0];
    expect(head).toContain('<meta name="theme-color" content="#0B1220">');
    // the saved choice is applied before the stylesheet, so light users never see a dark flash
    expect(head.indexOf("localStorage.getItem('elfe.theme')")).toBeGreaterThan(-1);
    expect(head.indexOf("localStorage.getItem('elfe.theme')")).toBeLessThan(head.indexOf('/app.css'));
    expect(swimToday).toMatch(/<button class="theme-toggle" type="button" aria-label="Switch to light theme" hidden>/);
    expect(swimToday).toContain('<script type="module" src="/app.js"></script>');
    expect(swimToday.split('</main>')[0]).not.toContain('<script src');
  });
  it('shows freshness and the disclaimer', () => {
    const p = windowPage({ window: 'today', days: [day(all)], now });
    expect(p).toContain('Updated 4 min ago');
    expect(p).toContain('Unofficial. Not affiliated with Edinburgh Leisure.');
  });

  it('escapes session text', () => {
    const p = windowPage({ window: 'today', days: [day([mk({ title: '<script>x</script>' })])], now });
    expect(p).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(p).not.toContain('<script>x</script>');
  });
});
