// @vitest-environment happy-dom
// Find a venue as wired up in public/app.js: the real script on the real server-rendered page. The matching itself
// (findNames) is tested in core.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { homePage } from '../src/render/pages';
import { parseView } from '../src/view';

const { document, navigator, Event, KeyboardEvent } = globalThis as any; // tsc only knows the Worker's types
const now = new Date('2026-12-16T09:00:00Z');
const $ = (sel: string) => document.querySelector(sel);
const $$ = (sel: string): any[] => [...document.querySelectorAll(sel)];

const input = () => $('#vf');
const type = (q: string) => { input().value = q; input().dispatchEvent(new Event('input', { bubbles: true })); };
const enter = () => { const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); input().dispatchEvent(e); return e; };
const shown = () => $$('.venue-options label:not([hidden]) span:not(.km)').map((s) => s.textContent);
const headings = () => $$('.venue-area:not([hidden])').map((h) => h.textContent);
const ticked = () => $$('input[name="venue"]:checked').map((i) => i.value);
const box = (slug: string) => $(`input[name="venue"][value="${slug}"]`);
let total = 0;

beforeEach(async () => {
  vi.useFakeTimers(); // a ticked venue refetches the results after 150 ms: never here
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  navigator.sendBeacon = () => true;
  const page = String(homePage({ view: parseView('/', new URLSearchParams('what=gym'), now)!, days: [], now, path: '/', noindex: true }));
  document.body.innerHTML = page.slice(page.indexOf('<main'), page.indexOf('</main>')); // no <head>: nothing to download
  const { lat, lng } = box('ainslie-park-leisure-centre').dataset; // the visitor stands there; app.js looks for geolocation as it loads
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: any) => ok({ coords: { latitude: +lat, longitude: +lng } }) } });
  total = shown().length;
  vi.resetModules();
  // @ts-ignore plain browser script, no types
  await import('../public/app.js');
  $('[data-venue-find]').closest('details').open = true;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Find a venue', () => {
  it('shows the box, and hides area headings with no venue left under them', () => {
    expect($('[data-venue-find]').hidden).toBe(false);
    const all = headings();
    expect(all.length).toBeGreaterThan(3);
    type('glenogle');
    expect(shown()).toEqual(['Glenogle Swim Centre']);
    expect(headings()).toEqual(['Leith & North']);
    type('zzzz');
    expect(headings()).toEqual([]);
    expect($('.venue-find__status').textContent).toBe('No venue like “zzzz”');
    type('');
    expect(headings()).toEqual(all);
    expect(shown()).toHaveLength(total);
  });

  it('Enter ticks the only venue left, and never unticks it or submits the form', () => {
    type('glenogle');
    expect(enter().defaultPrevented).toBe(true);
    expect(ticked()).toEqual(['glenogle-swim-centre']);
    enter();
    expect(ticked()).toEqual(['glenogle-swim-centre']);
  });

  it('Enter ticks nothing while several venues are left, or before anything is typed', () => {
    type('swim centre');
    expect(shown().length).toBeGreaterThan(1);
    enter();
    type('');
    expect(enter().defaultPrevented).toBe(true);
    expect(ticked()).toEqual([]);
  });

  it('closing the panel resets the search and keeps ticked venues', async () => {
    type('glenogle');
    enter();
    const panel = input().closest('details');
    panel.open = false;
    await vi.runAllTicks();
    expect(input().value).toBe('');
    expect($('.venue-find__status').textContent).toBe('');
    expect(shown()).toHaveLength(total);
    expect(ticked()).toEqual(['glenogle-swim-centre']);
  });
});

describe('Near me after a search', () => {
  it('clears the search, so the venue it ticks is visible', () => {
    type('theatre');
    expect(shown()).not.toContain('Ainslie Park Leisure Centre');
    $('[data-near-me]').click();
    expect(input().value).toBe('');
    expect(ticked()).toEqual(['ainslie-park-leisure-centre']);
    expect(shown()).toHaveLength(total);
    expect(shown()[0]).toBe('Ainslie Park Leisure Centre');
  });
  it('keeps area headings hidden from then on: the list is by distance', () => {
    $('[data-near-me]').click();
    type('glenogle');
    expect(headings()).toEqual([]);
    type('');
    expect(headings()).toEqual([]);
  });
});
