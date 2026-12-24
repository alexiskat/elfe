import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import { CHIP_CATS } from '../src/activities';
import { llmsTxt, robotsTxt, sitemapXml, websiteJsonLd } from '../src/seo';
import { homePage } from '../src/render/pages';
import { parseView } from '../src/view';
import { venues } from '../src/venues';
import worker from '../src/worker';
import type { Env } from '../src/types';

const now = new Date('2026-12-16T12:00:00Z');

describe('robots.txt', () => {
  const txt = robotsTxt();
  it('allows everything public and keeps crawlers off machine endpoints', () => {
    expect(txt).toContain('User-agent: *\n');
    expect(txt).toContain('Allow: /\n');
    for (const p of ['/_frag/', '/_data/', '/_hit', '/cal/']) expect(txt).toContain(`Disallow: ${p}\n`);
    expect(txt).toContain('Sitemap: https://elfe.cc/sitemap.xml');
  });
  it('names the AI crawlers, each in a group that repeats the disallows', () => {
    for (const bot of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'CCBot']) {
      expect(txt).toContain(`User-agent: ${bot}\n`);
    }
    // A crawler obeys only its most specific group, so the named group needs the same rules as *.
    const groups = txt.split('\n\n').filter((g) => g.includes('User-agent:'));
    expect(groups.length).toBe(2);
    for (const g of groups) expect(g).toContain('Disallow: /_data/');
  });
});

describe('sitemap.xml', () => {
  const xml = sitemapXml(now);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  it('lists home, path views, venues, data sources and about', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    for (const u of ['/', '/today', '/weekend', '/weekend/swim', '/tomorrow/kids', '/lessons', '/venues', '/venues/royal-commonwealth-pool', '/sources', '/about']) {
      expect(locs).toContain('https://elfe.cc' + u);
    }
    // 1 home + 3 windows + window x chip (each Activity and Kids) - /today/swim (301s to /) + lessons + venues index + each venue + sources + about
    expect(locs.length).toBe(1 + 3 + (3 * Object.keys(CHIP_CATS).length - 1) + 1 + 1 + venues.length + 1 + 1);
    expect(new Set(locs).size).toBe(locs.length);
  });
  it('leaves out redirects', () => expect(locs).not.toContain('https://elfe.cc/today/swim'));
  it('dates the timetable pages, not the static ones', () => {
    expect(xml).toContain('<url><loc>https://elfe.cc/</loc><lastmod>2026-12-16</lastmod></url>');
    expect(xml).toContain('<url><loc>https://elfe.cc/about</loc></url>');
  });
});

describe('llms.txt', () => {
  const txt = llmsTxt();
  it('follows llmstxt.org: H1, then a summary blockquote', () => {
    expect(txt).toMatch(/^# elfe\n\n> /);
  });
  it('explains the URLs, freshness, the disclaimer and where to book', () => {
    for (const s of ['/weekend/kids', 'days=', 'what=', 'who=kids', 'from=', 'to=', 'venue=', '15 minutes', 'Unofficial', 'not affiliated with Edinburgh Leisure', 'book']) {
      expect(txt).toContain(s);
    }
  });
  it('lists every venue page', () => {
    for (const v of venues) expect(txt).toContain(`(https://elfe.cc/venues/${v.slug})`);
  });
});

describe('page head', () => {
  const page = (path: string, query = '') =>
    homePage({ view: parseView(path, new URLSearchParams(query), now)!, days: [], now, path, noindex: query !== '' });
  it('has Open Graph and Twitter tags matching the title and canonical', () => {
    const p = page('/weekend/kids');
    const title = p.match(/<title>([^<]+)<\/title>/)![1];
    expect(p).toContain(`<meta property="og:title" content="${title}">`);
    expect(p).toContain('<meta property="og:url" content="https://elfe.cc/weekend/kids">');
    expect(p).toMatch(/<meta property="og:description" content="[^"]+">/);
    expect(p).toContain('<meta property="og:type" content="website">');
    expect(p).toContain('<meta property="og:locale" content="en_GB">');
    expect(p).toMatch(/<meta name="twitter:card" content="summary(_large_image)?">/);
    expect(p).toMatch(/<meta name="description" content="[^"]+">/);
    expect(p).toContain('<meta name="theme-color"');
  });
  it('carries WebSite JSON-LD on the home page only', () => {
    const ld = (p: string) => [...p.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].map((m) => JSON.parse(m[1]));
    expect(ld(page('/'))).toEqual([websiteJsonLd()]);
    expect(websiteJsonLd()).toMatchObject({ '@context': 'https://schema.org', '@type': 'WebSite', url: 'https://elfe.cc/', inLanguage: 'en-GB' });
    expect(ld(page('/today'))).toEqual([]);
  });
});

describe('routes', () => {
  const env = {} as Env;
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const req = (path: string, init?: RequestInit) => worker.fetch(new Request('https://elfe.cc' + path, init), env, ctx);
  beforeEach(() => {
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it.each([
    ['/robots.txt', 'text/plain'],
    ['/sitemap.xml', 'application/xml'],
    ['/llms.txt', 'text/plain'],
  ])('serves %s', async (path, type) => {
    const res = await req(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain(type);
    expect(res.headers.get('cache-control')).toContain('public');
  });
  it('www redirects to the apex, keeping path and query', async () => {
    const res = await worker.fetch(new Request('https://www.elfe.cc/today?x=1'), env, ctx);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://elfe.cc/today?x=1');
  });
  it('machine endpoints say noindex, whatever they answer', async () => {
    expect((await req('/_hit')).headers.get('x-robots-tag')).toBe('noindex'); // GET: 405
    expect((await req('/_data/nope')).headers.get('x-robots-tag')).toBe('noindex');
    expect((await req('/cal/2020-01-01/1/x.ics')).headers.get('x-robots-tag')).toBe('noindex');
  });
});
