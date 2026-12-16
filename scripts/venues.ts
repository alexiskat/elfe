// One-off: regenerate src/venues.json from the venue pages on www.edinburghleisure.co.uk.
// Run: node scripts/venues.ts
import { writeFileSync } from 'node:fs';
import { fixVenue } from './venue-fixes.ts';

const BASE = 'https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/';
const UA = { 'user-agent': 'elfe venue snapshot (unofficial timetable viewer)' };

function unescapeHtml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// Leisure venues carry <timetable-block>; golf courses carry <timetable-block-activity> with the same fields.
async function blockData(url: string): Promise<{ data: Record<string, any>; golf: boolean } | null> {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  const html = await res.text();
  const m = html.match(/<timetable-block :data="([^"]*)"/) ?? html.match(/<timetable-block-activity :data="([^"]*)"/);
  if (!m) return null;
  return { data: JSON.parse(unescapeHtml(m[1])), golf: !html.includes('<timetable-block :data=') };
}

const list: { id: number; title: string; url: string }[] = (await blockData(BASE))!.data.venues;
const out = [];
for (const v of list) {
  const b = await blockData(v.url);
  // Only golf courses among the activity-block venues have sessions (checked 2026-12-16); the rest are empty.
  if (!b || (b.golf && !/golf course/i.test(v.title))) { console.log(`skip (no timetable): ${v.title}`); continue; }
  const d = b.data;
  out.push(fixVenue({
    postId: v.id,
    code: d.venue_id,
    name: v.title,
    slug: new URL(v.url).pathname.split('/').filter(Boolean).pop(),
    address: [d.address_line_1, d.address_line_2].filter((x: string) => x && x !== v.title).join(', '),
    postcode: d.postcode,
    lat: Number(d.latitude),
    lng: Number(d.longitude),
    url: v.url,
    ...(b.golf ? { golf: true } : {}),
  }));
  await new Promise((r) => setTimeout(r, 500));
}
out.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(new URL('../src/venues.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${out.length} venues`);
