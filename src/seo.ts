// What search engines and AI assistants read: robots.txt, sitemap.xml, llms.txt and the home page's JSON-LD.
import { CHIP_CATS } from './activities';
import { SITE } from './render/layout';
import { londonDate } from './time';
import { venues } from './venues';

const WINDOWS = ['today', 'tomorrow', 'weekend'] as const;
const CHIPS = Object.keys(CHIP_CATS);

// Named so a reader (or a blanket AI block upstream) can see they are wanted. Current tokens, Dec 2026.
const AI_BOTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',               // OpenAI
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User',          // Anthropic
  'PerplexityBot', 'Perplexity-User',                      // Perplexity
  'Google-Extended', 'Applebot-Extended',                  // Gemini, Apple Intelligence
  'meta-externalagent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User', 'CCBot',
];

export function robotsTxt(): string {
  // A crawler obeys only its most specific group, so the named group repeats the rules of *.
  const rules = ['Allow: /', 'Disallow: /_frag/', 'Disallow: /_data/', 'Disallow: /_hit', 'Disallow: /cal/'].join('\n');
  return `# elfe: an unofficial, faster view of Edinburgh Leisure's public timetable.
# Search engines and AI assistants are welcome. See ${SITE}/llms.txt

User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
${rules}

${AI_BOTS.map((b) => `User-agent: ${b}`).join('\n')}
${rules}

Sitemap: ${SITE}/sitemap.xml
`;
}

export function sitemapXml(now: Date): string {
  const today = londonDate(now);
  const timetables = ['/', ...WINDOWS.map((w) => `/${w}`), ...WINDOWS.flatMap((w) => CHIPS.map((c) => `/${w}/${c}`))]
    .filter((p) => p !== '/today/swim') // 301s to / (worker.ts)
    .concat(venues.map((v) => `/venues/${v.slug}`));
  const url = (p: string, lastmod?: string) => `<url><loc>${SITE}${p}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...timetables.map((p) => url(p, today)), url('/lessons'), url('/venues'), url('/sources'), url('/about')].join('\n')}
</urlset>
`;
}

export const websiteJsonLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'elfe',
  url: `${SITE}/`,
  description: "What's on in Edinburgh today: swims, fitness classes, gym, climbing walls, the Hillend ski slope, golf, theatre, films and kids' sessions, with live spaces where they're published and links to book.",
  inLanguage: 'en-GB',
});

export function llmsTxt(): string {
  return `# elfe

> elfe (${SITE}) is an unofficial, fast, phone-friendly view of Edinburgh Leisure's public timetable: swimming, fitness classes, gym sessions, golf tee times and kids' activities at their venues across Edinburgh, Scotland, with live spaces. Unofficial: elfe is not affiliated with Edinburgh Leisure. It also lists performances at the Festival, King's, Studio, Traverse, Royal Lyceum, Church Hill and Bedlam theatres, and films at the Filmhouse, Dominion and Scotsman Picturehouse, read once a day from their own sites. Nobody books on elfe; every session links to the venue's own site to book.

- Covers today and the next 6 days. Times are UK time (Europe/London).
- Data comes from Edinburgh Leisure's public timetable and is at most about 15 minutes old. Spaces change fast, so treat them as a guide.
- Pages are plain server-rendered HTML; no JavaScript is needed to read them.

### URLs

Path views (indexed): \`/today\`, \`/tomorrow\`, \`/weekend\`, and \`/{today|tomorrow|weekend}/{swim|fitness|gym|golf|theatre|film|event|exhibition|kids}\`, e.g. ${SITE}/weekend/kids. \`/\` is swimming today.

Any mix of filters works as query parameters on \`/\` (comma-separated lists):

- \`days=\`: weekday keys \`mon,tue,wed,thu,fri,sat,sun\` within the next 7 days (default today)
- \`what=\`: \`swim,fitness,gym,golf,theatre,film,event,exhibition\`, or \`all\` (default swim; golf, theatre, film, events and exhibitions are only shown when asked for)
- \`who=kids\`: only kids' and family sessions
- \`from=\`, \`to=\`: hour of day, 0-23 (\`to\` is exclusive)
- \`venue=\`: venue slugs from the list below

Example, kids' swimming this weekend in the afternoon at two pools: ${SITE}/?days=sat,sun&what=swim&who=kids&from=12&to=17&venue=royal-commonwealth-pool,portobello-swim-centre

## Pages

- [Swimming today](${SITE}/): the home page
- [Everything this weekend](${SITE}/weekend)
- [Kids and family this weekend](${SITE}/weekend/kids)
- [Venues](${SITE}/venues): every venue with address and map position
- [Data sources](${SITE}/sources): where each timetable comes from and how fresh it is
- [About](${SITE}/about): what elfe is, privacy, booking

## Venues

${venues.map((v) => `- [${v.name}](${SITE}/venues/${v.slug}): ${v.address}, ${v.postcode}${v.golf ? ' (golf course)' : ''}`).join('\n')}
`;
}
