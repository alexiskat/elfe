import { describe, it, expect } from 'vitest';
import { ACTIVITIES, CHIP_CATS, NOT_IN_ALL, WHATS } from '../src/activities';
import { sitemapXml } from '../src/seo';

// no @types/node here: the same way providers.test.ts reads wrangler.jsonc
const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string, e: string): string } } }).process.getBuiltinModule('node:fs');
const css = fs.readFileSync('public/app.css', 'utf8');

describe('Activity catalogue', () => {
  it('gives each Activity a unique id and category, and keeps Kids apart', () => {
    expect(new Set(WHATS).size).toBe(ACTIVITIES.length);
    expect(new Set(ACTIVITIES.map((a) => a.category)).size).toBe(ACTIVITIES.length);
    expect(WHATS).not.toContain('kids');
    expect(CHIP_CATS.kids).toBe('kids-family');
    expect([...NOT_IN_ALL]).toEqual(['golf', 'theatre', 'film', 'events', 'exhibitions']);
  });
  it('has a colour in both themes and a .kind rule in app.css for each Activity', () => {
    for (const { id } of ACTIVITIES) {
      expect(css.match(new RegExp(`--color-${id}:\\s*#[0-9A-Fa-f]{6}`, 'g')), id).toHaveLength(2); // dark, then light
      expect(css, id).toMatch(new RegExp(`\\.kind--${id}, \\.card\\[data-kind="${id}"\\], \\.chip--check:has\\(input\\[value="${id}"\\]\\) \\{ --kind: var\\(--color-${id}\\); \\}`));
    }
  });
  it('has path views for each Activity and Kids in the sitemap', () => {
    const xml = sitemapXml(new Date('2026-12-16T12:00:00Z'));
    for (const chip of Object.keys(CHIP_CATS)) expect(xml, chip).toContain(`https://elfe.cc/weekend/${chip}</loc>`);
  });
});
