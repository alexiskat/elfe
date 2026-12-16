// One-off: regenerate src/venues.json from the venue pages on www.edinburghleisure.co.uk.
// Run: node scripts/venues.ts
import { writeFileSync } from 'node:fs';

const BASE = 'https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/';
const UA = { 'user-agent': 'elfe venue snapshot (unofficial timetable viewer)' };

function unescapeHtml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

async function blockData(url: string): Promise<Record<string, any> | null> {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  const m = (await res.text()).match(/<timetable-block :data="([^"]*)"/);
  if (!m) return null; // golf courses have no timetable block; golf is excluded anyway
  return JSON.parse(unescapeHtml(m[1]));
}

const list: { id: number; title: string; url: string }[] = (await blockData(BASE))!.venues;
const out = [];
for (const v of list) {
  const d = await blockData(v.url);
  if (!d) { console.log(`skip (no timetable): ${v.title}`); continue; }
  out.push({
    postId: v.id,
    code: d.venue_id,
    name: v.title,
    slug: new URL(v.url).pathname.split('/').filter(Boolean).pop(),
    address: [d.address_line_1, d.address_line_2].filter((x: string) => x && x !== v.title).join(', '),
    postcode: d.postcode,
    lat: Number(d.latitude),
    lng: Number(d.longitude),
    url: v.url,
  });
  await new Promise((r) => setTimeout(r, 500));
}
out.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(new URL('../src/venues.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${out.length} venues`);
