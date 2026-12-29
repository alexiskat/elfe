// Daily: this week's theatre performances and film showings, one D1 `daily` row per provider (src/providers/stage.ts).
// Run: node scripts/stage.ts stage.sql   (CI: .github/workflows/stage.yml, which then loads the file into D1)
// Requests are 3 s apart per site (~7 min in all). A site that fails gets no row, so its last good copy stays.
// Reads only pages their robots.txt allows: never the cinemas' /graphql or /checkout, nor Spektrix or Assembly Roxy's
// data server (assemblyroxy.pazaz.studio), which both disallow everything.
// Facts only: no descriptions, images or names of cast and staff.
import type { Show, Showing } from '../src/providers/stage';

const UA = { 'user-agent': 'elfe.cc stage and screen listings (timetable viewer)' };
const DAYS = 9; // the site shows 7; two more in case the next run fails

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', pound: '£', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', eacute: 'é' };
const point = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
/** HTML → plain text: tags out, entities decoded, spaces collapsed. */
export const text = (s: string) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, h, d, n) => (h ? point(parseInt(h, 16)) : d ? point(+d) : NAMED[n.toLowerCase()] ?? m)).replace(/\s+/g, ' ').trim();

const london = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London', dateStyle: 'short', timeStyle: 'short' }); // "2026-12-28 15:30"
/** The London dates to keep, first and last. */
export function dateRange(now: Date): [string, string] {
  const from = london.format(now).slice(0, 10);
  return [from, new Date(Date.parse(from) + (DAYS - 1) * 86_400_000).toISOString().slice(0, 10)];
}
type Range = [string, string];
const inRange = (local: string, [from, to]: Range) => local.slice(0, 10) >= from && local.slice(0, 10) <= to;

/** "Approx. 2 hours 10 minutes (including interval)" → 130. "90 mins plus interval" → undefined: the end isn't known. */
export function minutes(s: string): number | undefined {
  if (/plus/i.test(s)) return undefined;
  const h = s.match(/(\d+)\s*h(?:ou)?rs?\b/i), m = s.match(/(\d+)\s*min/i);
  const n = (h ? +h[1] * 60 : 0) + (m && (!h || m.index! < (s.indexOf('(') + 1 || Infinity)) ? +m[1] : 0);
  return n > 0 && n < 600 ? n : undefined;
}
/** "STRICTLY 14+ Do not admit…" → "14+". */
export const ageOf = (s: string): string | undefined => s.match(/\b\d{1,2}\s?\+/)?.[0].replace(/\s/, '') ?? (/\ball ages\b/i.test(s) ? 'All ages' : undefined);
/** Every £ amount in a text → "£15", or "£15–£40". */
export function prices(s: string): string | undefined {
  const ps = [...s.matchAll(/£\s?(\d+(?:\.\d\d)?)/g)].map((m) => +m[1]).sort((a, b) => a - b);
  const gbp = (n: number) => `£${Number.isInteger(n) ? n : n.toFixed(2)}`;
  return !ps.length ? undefined : ps[0] === ps.at(-1) ? gbp(ps[0]) : `${gbp(ps[0])}–${gbp(ps.at(-1)!)}`;
}
/** "7:30pm", "2pm", "19.30" → "19:30". */
export function clock(s: string): string | undefined {
  const m = s.trim().match(/^(\d{1,2})(?:[:.](\d\d))?\s*([ap]m)?$/i);
  if (!m || (!m[2] && !m[3])) return undefined;
  const h = m[3] ? (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0) : +m[1];
  return h < 24 && +(m[2] ?? 0) < 60 ? `${String(h).padStart(2, '0')}:${m[2] ?? '00'}` : undefined;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Mon 4 Jan" → the first such date from `from` on, "2027-01-04". */
export function datedFrom(s: string, from: string): string | undefined {
  const m = s.match(/(\d{1,2})\s+([a-z]{3})/i), mon = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || mon < 0) return undefined;
  const md = `${String(mon + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`, y = +from.slice(0, 4);
  return `${md >= from.slice(5) ? y : y + 1}-${md}`;
}

// ---- Filmhouse and Dominion (INDY Systems): each film page lists its showings as schema.org data.
const nodes = (x: any): any[] => (Array.isArray(x) ? x.flatMap(nodes) : x && typeof x === 'object' ? [x, ...nodes(x['@graph'])] : []);

/** One film page → the film and its showings in range; null if it has none. */
export function parseFilm(html: string, url: string, venue: string, range: Range): Show | null {
  const all = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => { try { return nodes(JSON.parse(m[1])); } catch { return []; } });
  const film = all.find((n) => n['@type'] === 'Movie' && n.name);
  const booking = `${new URL(url).origin}/checkout/showing/`;
  const times = all.filter((n) => n['@type'] === 'ScreeningEvent').flatMap((n): Showing[] => {
    const start = Date.parse(n.startDate), id = String(n.url).match(/\/(\d+)\/?$/)?.[1];
    if (Number.isNaN(start) || !id || !String(n.url).startsWith(booking)) return [];
    const local = london.format(start), mins = Math.round((Date.parse(n.endDate) - start) / 60_000), stock = String(n.offers?.availability);
    if (!inRange(local, range)) return [];
    return [{ id, start: local, ...(mins > 0 && mins < 600 ? { mins } : {}), book: n.url, ...(/SoldOut/.test(stock) ? { badge: 'Sold out' as const } : /LimitedAvailability/.test(stock) ? { badge: 'Few left' as const } : {}) }];
  });
  if (!film || !times.length) return null;
  const age = text(String(film.contentRating ?? '')), pt = String(film.duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  const length = pt ? +(pt[1] ?? 0) * 60 + +(pt[2] ?? 0) : 0, genre = text(String(film.genre ?? ''));
  return {
    title: text(film.name), venue, details: url, ...(age === 'U' ? { kids: true as const } : {}), ...(age && age !== 'TBC' && age.length <= 8 ? { age } : {}),
    ...(genre ? { genre } : {}), ...(length ? { length } : {}), times,
  };
}

// ---- Capital Theatres: whats-on.json (their own listing's data) says what's on when; each show's page adds price, length, age, sold out.
export interface CapitalItem { id: string; type: string; venue: string[]; genre: string[]; instances: { date: string; booking_url: string; iframe_id: string }[] }
const CAPITAL_BOOK = 'https://www.capitaltheatres.com/book-online/';

export function parseCapital(item: CapitalItem, html: string, url: string, range: Range): Show {
  const title = text([...html.matchAll(/<h1(?![^>]*dialogTitle)[^>]*>([\s\S]*?)<\/h1>/g)][0]?.[1] ?? '');
  if (!title) throw new Error(`${url}: no title, did the page change?`);
  const facts = new Map([...html.matchAll(/<dt[^>]*>((?:(?!<dt)[\s\S])*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [text(m[1]).toLowerCase(), text(m[2])]));
  const rows = html.split('event-instance__time-list--item').slice(1);
  if (!rows.length) throw new Error(`${url}: no performances, did the page change?`);
  const length = minutes(facts.get('running time') ?? ''), age = ageOf(facts.get('age suitability') ?? '');
  const times = item.instances.filter((i) => inRange(i.date, range) && i.booking_url.startsWith(CAPITAL_BOOK)).map((i): Showing => {
    const row = rows.find((r) => r.includes(`/book-online/${i.iframe_id}/`)) ?? '';
    const price = prices(text(row.match(/event-instance__price">([\s\S]*?)<\/p>/)?.[1] ?? '')), status = row.match(/\bstatus="([^"]*)"/)?.[1];
    return {
      id: i.iframe_id, start: i.date.slice(0, 16), ...(length ? { mins: length } : {}), book: i.booking_url, ...(price ? { price } : {}),
      ...(status === 'sold-out' ? { badge: 'Sold out' as const } : status === 'last-few' || status === 'limited' ? { badge: 'Few left' as const } : {}),
    };
  });
  const genre = item.genre[0]?.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return { title, venue: item.venue[0], details: url, ...(item.genre.includes('family') ? { kids: true as const } : {}), ...(age ? { age } : {}), ...(genre ? { genre } : {}), ...(length ? { length } : {}), times };
}

// ---- Traverse: the What's On pages list events by first date; each event's page has its times.
export const parseTraverseList = (html: string) =>
  [...html.matchAll(/<a href="(https:\/\/www\.traverse\.co\.uk\/whats-on\/[a-z0-9-]+)" class="c-event"([\s\S]*?)<\/a>/g)].flatMap((m) => {
    const ds = [...m[2].matchAll(/datetime="(\d{4}-\d\d-\d\d)/g)].map((d) => d[1]);
    return ds.length ? [{ url: m[1], from: ds[0], to: ds.at(-1)! }] : [];
  });

/** One event page → its performances in range; null when it isn't at the Traverse (touring, online). */
export function parseTraverse(html: string, url: string, range: Range): Show | null {
  const title = text(html.match(/c-page-header__title-text">([\s\S]*?)<\/span>/)?.[1] ?? '');
  const facts = new Map([...html.matchAll(/c-metadata__key">([\s\S]*?)<\/span>\s*<span class="c-metadata__value">([\s\S]*?)<\/span>/g)].map((m) => [text(m[1]).toLowerCase(), text(m[2])]));
  const rows = html.split('class="c-instance"').slice(1);
  if (!title || !rows.length) throw new Error(`${url}: no title or performances, did the page change?`);
  const room = facts.get('venue') ?? '';
  if (!/traverse/i.test(room)) return null;
  const length = minutes(facts.get('duration') ?? ''), age = ageOf(facts.get('age guide') ?? ''), price = prices(facts.get('price') ?? '');
  const times = rows.flatMap((r): Showing[] => {
    const date = datedFrom(text(r.match(/c-instance__date[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''), range[0]);
    const at = clock(text(r.match(/c-instance__time[^>]*>([\s\S]*?)<\/time>/)?.[1] ?? '')), id = r.match(/traverse\.co\.uk\/book\?id=(\d+)/)?.[1];
    if (!date || !at || !id || !inRange(date, range)) return [];
    return [{ id, start: `${date} ${at}`, ...(length ? { mins: length } : {}), book: `https://www.traverse.co.uk/book?id=${id}`, ...(price ? { price } : {}), room }];
  });
  const kids = [...html.matchAll(/c-tag--keyword">([^<]*)</g)].some((m) => /famil|child|kids/i.test(m[1]));
  return times.length ? { title, venue: 'traverse-theatre', details: url, ...(kids ? { kids: true as const } : {}), ...(age ? { age } : {}), ...(length ? { length } : {}), times } : null;
}

// ---- Royal Lyceum: the What's On page lists events with their first and last date; each event's page has its times.
export const parseLyceumList = (html: string) => html.split('c-media--event').slice(1).flatMap((card) => {
  const url = card.match(/href="(https:\/\/lyceum\.org\.uk\/events\/[a-z0-9-]+)"/)?.[1], title = text(card.match(/c-media__title[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? '');
  const ds = [...card.matchAll(/datetime="(\d{4}-\d\d-\d\d)/g)].map((d) => d[1]);
  // "Secret Seats" is a cheaper ticket for a show already listed; courses aren't performances
  return url && ds.length && !/secret seats|\bcourses?\b|workshop/i.test(title) ? [{ url, from: ds[0], to: ds.at(-1)! }] : [];
});

export function parseLyceum(html: string, url: string, range: Range): Show {
  const title = text(html.match(/c-page-header__title[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '');
  const facts = new Map([...html.matchAll(/c-meta__key">([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [text(m[1]).toLowerCase(), text(m[2])]));
  const rows = html.split('<event-manager').filter((r) => r.includes('c-instance__date"'));
  if (!title || !rows.length) throw new Error(`${url}: no title or performances, did the page change?`);
  const length = minutes(facts.get('running time') ?? ''), age = ageOf(facts.get('age') ?? '');
  const times = rows.flatMap((r): Showing[] => {
    const date = datedFrom(text(r.match(/c-instance__date">([\s\S]*?)<span/)?.[1] ?? ''), range[0]);
    const at = clock(text(r.match(/c-instance__datetime">([\s\S]*?)<\/span>/)?.[1] ?? '')), id = r.match(/lyceum\.org\.uk\/book\/instance\/(\d+)/)?.[1];
    if (!date || !at || !id || !inRange(date, range)) return [];
    const said = text(r.match(/availabilityOverride&#039; : &#039;([\s\S]*?)&#039;/)?.[1] ?? ''); // mostly "syncValue": asks Spektrix, which we don't
    return [{ id, start: `${date} ${at}`, ...(length ? { mins: length } : {}), book: `https://lyceum.org.uk/book/instance/${id}`, ...(/sold out/i.test(said) ? { badge: 'Sold out' as const } : /limited|last few|few left/i.test(said) ? { badge: 'Few left' as const } : {}) }];
  });
  return { title, venue: 'royal-lyceum-theatre', details: url, ...(age ? { age } : {}), ...(length ? { length } : {}), times };
}

// ---- Church Hill Theatre (Culture Edinburgh): the venue's page holds its whole programme, times in UTC, in its page data.
export function parseChurchHill(html: string, range: Range): Show[] {
  const data = html.replaceAll('\\"', '"');
  const cards = new Map([...html.matchAll(/<a[^>]*href="\/events\/([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter((m) => m[2].includes('Church Hill Theatre')).map((m) => [m[1], m[2]]));
  const found = [...cards].flatMap(([slug, card]) => {
    const end = data.search(new RegExp(`"slug":"${slug}","type":\\[`)), from = data.lastIndexOf('"performances":[', end);
    const own = end < 0 || from < 0 ? '' : data.slice(from, end);
    return !own || /"slug":"[^"]+","type":\[/.test(own) ? [] : [{ slug, card, own, type: data.slice(end).match(/"type":\["([a-z -]+)"/)?.[1] }];
  });
  if (!found.length) throw new Error('Church Hill Theatre: no events found, did the page change?');
  return found.flatMap(({ slug, card, own, type }): Show[] => {
    const details = `https://cultureedinburgh.com/events/${slug}`;
    const times = own.split('"firstInstanceDateTime":"').slice(1).flatMap((r): Showing[] => {
      const start = Date.parse(r.slice(0, r.indexOf('"'))), id = r.match(/"id":"([0-9a-f]{12,})"/)?.[1];
      if (Number.isNaN(start) || !id) return [];
      const local = london.format(start), book = r.match(/"bookingUrl":"(https:\/\/[^"\\\s]+)"/)?.[1] ?? details;
      return inRange(local, range) && local.slice(11) >= '07:00' // 04:00 is their placeholder for "time to come"
        ? [{ id, start: local, book, ...(/"soldOut":true/.test(r) ? { badge: 'Sold out' as const } : {}) }] : [];
    });
    const title = text(card.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''), genre = type?.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    return title && times.length ? [{ title, venue: 'church-hill-theatre', details, ...(/famil|child/i.test(type ?? '') ? { kids: true as const } : {}), ...(genre && genre !== 'Theatre' ? { genre } : {}), times }] : [];
  });
}

// ---- Bedlam: its ticket shop (pretix) lists events; one with several dates has a calendar page per week.
const BEDLAM = 'https://tickets.bedlamtheatre.co.uk/';
/** "2027-01-20T19:30:00+00:00" and the end's clock time → start and length. */
const pretixTime = (s: string): Pick<Showing, 'start' | 'mins'> | undefined => {
  const at = Date.parse(s.match(/data-time="([^"]+)"/)?.[1] ?? '');
  if (Number.isNaN(at)) return undefined;
  const start = london.format(at), end = [...s.matchAll(/<time datetime="(\d\d):(\d\d)"/g)][1];
  const mins = end && (+end[1] * 60 + +end[2] - +start.slice(11, 13) * 60 - +start.slice(14) + 1440) % 1440;
  return { start, ...(mins ? { mins } : {}) };
};
export const parseBedlamList = (html: string) => html.split('<article').slice(1).flatMap((a) => {
  const m = a.match(/href="(https:\/\/tickets\.bedlamtheatre\.co\.uk\/([a-z0-9-]+)\/)"[^>]*>([\s\S]*?)<\/a>/i), ds = [...a.matchAll(/datetime="(\d{4}-\d\d-\d\d)"/g)].map((d) => d[1]);
  return m && ds.length ? [{ url: m[1], slug: m[2], title: text(m[3]), from: ds[0], to: ds.at(-1)!, once: pretixTime(a), soldOut: /sold out/i.test(text(a)) }] : [];
});
export function parseBedlamWeek(html: string, url: string, range: Range): Showing[] {
  if (!html.includes('data-date="')) throw new Error(`${url}: no calendar, did the page change?`);
  return [...html.matchAll(/<a class="event ([^"]*)"\s+href="([^"]+)"([\s\S]*?)<\/a>/g)].flatMap(([, state, book, body]): Showing[] => {
    const t = pretixTime(body), id = book.startsWith(BEDLAM) ? book.match(/\/(\d+)\/$/)?.[1] : undefined;
    return t && id && inRange(t.start, range) ? [{ id, ...t, book, ...(/soldout/.test(state) ? { badge: 'Sold out' as const } : {}) }] : [];
  });
}
/** "2027-01-20" → "2027-W03", its ISO week. */
export function isoWeek(date: string): string {
  const d = new Date(date), day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3); // that week's Thursday decides the year
  return `${d.getUTCFullYear()}-W${String(Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 604_800_000) + 1).padStart(2, '0')}`;
}
const daysFrom = (from: string, to: string) => Array.from({ length: Math.max(0, (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1) }, (_, i) => new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10));

// ---- Assembly Roxy: no page lists everything, so follow the links from show to show; a show's booking page has its times.
type Dict = Record<string, unknown>;
/** Every object in a Nuxt page's data, its fields filled in one level deep. */
export function nuxtObjects(html: string): Dict[] {
  const m = html.match(/<script[^>]*__NUXT_DATA__[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('Assembly Roxy: no page data, did the site change?');
  const all: unknown[] = JSON.parse(m[1]); // a flat list: a field's value is its position in it
  return all.filter((o): o is Dict => !!o && typeof o === 'object' && !Array.isArray(o)).map((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? all[v] : v])));
}
export const roxyShows = (objects: Dict[]) => objects.filter((o) => typeof o.slug === 'string' && /^[a-z0-9-]+$/.test(o.slug) && typeof o.name === 'string' && 'first_performance_date' in o);
export function parseRoxy(html: string, show: Dict, range: Range): Show | null {
  const objects = nuxtObjects(html), raw = objects.find((o) => o.id === show.red61_event_id && 'ageSuitabilityTitle' in o);
  if (raw && !/roxy/i.test(String(raw.venue))) return null; // Assembly runs other venues in August
  const details = `https://assemblyroxy.com/whats-on/${show.slug}`, price = +String(show.price_from) > 0 ? `from ${prices(`£${show.price_from}`)}` : undefined;
  const seen = new Map(objects.filter((o) => typeof o.datetime === 'string' && o.eventid === show.red61_event_id && o.isCancelled !== true).map((o) => [String(o.id), o]));
  if (!seen.size) throw new Error(`${details}: no performances, did the page change?`);
  const times = [...seen].flatMap(([id, o]): Showing[] => {
    const start = String(o.datetime).slice(0, 16), mins = +String(o.duration);
    return inRange(start, range) ? [{ id: id.replace(/\D+/g, '-'), start, ...(mins > 0 && mins < 600 ? { mins } : {}), book: `${details}/performances`, ...(price ? { price } : {}), ...(raw?.subvenue ? { room: text(String(raw.subvenue)) } : {}), ...(o.is_sold_out === true ? { badge: 'Sold out' as const } : {}) }] : [];
  });
  const age = ageOf(String(raw?.ageSuitabilityTitle ?? '')), length = times[0]?.mins, genre = text(String(show.event_type ?? '')).replace(/^theatre$/i, '');
  return times.length ? { title: text(String(show.name)), venue: 'assembly-roxy', details, ...(/famil|child/i.test(genre) ? { kids: true as const } : {}), ...(age ? { age } : {}), ...(genre ? { genre } : {}), ...(length ? { length } : {}), times } : null;
}

type Get = (url: string) => Promise<string | null>; // null: 404, the page is gone
const must = async (get: Get, url: string) => { const s = await get(url); if (s === null) throw new Error(`${url}: not found, did it move?`); return s; };

const films = (origin: string, venue: string) => async (get: Get, range: Range): Promise<Show[]> => {
  const urls = [...(await must(get, `${origin}/sitemap.xml`)).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.startsWith(`${origin}/movie/`));
  const out: Show[] = [];
  for (const u of urls) { const page = await get(u); const s = page && parseFilm(page, u, venue, range); if (s) out.push(s); }
  if (!out.length) throw new Error(`${origin}: no showings on ${urls.length} film pages, did they change?`); // a cinema always has some
  return out;
};

export const SITES: Record<string, (get: Get, range: Range) => Promise<Show[]>> = {
  filmhouse: films('https://www.filmhouse.org.uk', 'filmhouse'),
  dominion: films('https://www.dominioncinema.co.uk', 'dominion-cinema'),
  scotsman: films('https://www.scotsmanpicturehouse.co.uk', 'scotsman-picturehouse'),
  capital: async (get, range) => {
    const items: CapitalItem[] = JSON.parse(await must(get, 'https://www.capitaltheatres.com/wp-content/uploads/whats-on.json'));
    const events = items.filter((i) => i.type === 'event');
    if (!events.length) throw new Error('Capital Theatres: no events listed, did the file change?');
    const out: Show[] = []; // may be empty: theatres go dark for a week
    for (const i of events.filter((e) => e.venue.length && e.instances.some((x) => inRange(x.date, range)))) {
      const url = `https://www.capitaltheatres.com/shows/${i.id}/`, page = await get(url);
      if (page) out.push(parseCapital(i, page, url, range));
    }
    return out;
  },
  traverse: async (get, range) => {
    const out: Show[] = [];
    for (let n = 1; n <= 5; n++) {
      const html = await must(get, `https://www.traverse.co.uk/whats-on${n > 1 ? `/page-${n}` : ''}`), list = parseTraverseList(html);
      if (!list.length) throw new Error(`Traverse: no events on page ${n}, did it change?`);
      for (const e of list.filter((x) => x.from <= range[1] && x.to >= range[0])) { const page = await get(e.url); const s = page && parseTraverse(page, e.url, range); if (s) out.push(s); }
      if (list.at(-1)!.from > range[1] || !html.includes(`/whats-on/page-${n + 1}"`)) break;
    }
    return out;
  },
  lyceum: async (get, range) => {
    const list = parseLyceumList(await must(get, 'https://lyceum.org.uk/whats-on')), out: Show[] = [];
    if (!list.length) throw new Error('Lyceum: no events listed, did the page change?');
    for (const url of new Set(list.filter((e) => e.from <= range[1] && e.to >= range[0]).map((e) => e.url))) {
      const page = await get(url), s = page && parseLyceum(page, url, range);
      if (s && s.times.length) out.push(s);
    }
    return out;
  },
  churchHill: async (get, range) => parseChurchHill(await must(get, 'https://cultureedinburgh.com/our-venues/church-hill-theatre'), range),
  bedlam: async (get, range) => {
    const home = await must(get, BEDLAM), out: Show[] = [];
    if (!/Upcoming events/i.test(home)) throw new Error('Bedlam: no list of events, did the page change?'); // the list may be empty: students' holidays
    for (const e of parseBedlamList(home).filter((x) => x.from <= range[1] && x.to >= range[0])) {
      const times: Showing[] = [];
      if (e.once) times.push({ id: e.slug, ...e.once, book: e.url, ...(e.soldOut ? { badge: 'Sold out' as const } : {}) });
      else for (const w of new Set(daysFrom(e.from > range[0] ? e.from : range[0], e.to < range[1] ? e.to : range[1]).map(isoWeek))) times.push(...parseBedlamWeek(await must(get, `${e.url}?date=${w}`), e.url, range));
      if (times.length) out.push({ title: e.title, venue: 'bedlam-theatre', details: e.url, times });
    }
    return out;
  },
  roxy: async (get, range) => {
    const R = 'https://assemblyroxy.com', shows = new Map(roxyShows(nuxtObjects(await must(get, `${R}/`))).map((s) => [s.slug as string, s])), out: Show[] = [];
    if (!shows.size) throw new Error('Assembly Roxy: no shows on the home page, did it change?');
    let left = 40; // shortcut: at most 40 show pages; they had 12 in December 2026. Raise it if the log says it ran out
    for (const slug of shows.keys()) { // grows as it goes: a Map's loop also visits what's added on the way
      if (!left--) { console.log('note roxy: more than 40 shows, the rest were not read'); break; }
      const page = await get(`${R}/whats-on/${slug}`);
      for (const s of page ? roxyShows(nuxtObjects(page)) : []) if (!shows.has(s.slug as string)) shows.set(s.slug as string, s);
    }
    const day = (x: unknown) => String(x ?? '').slice(0, 10);
    for (const s of shows.values()) {
      if (!s.first_performance_date || day(s.first_performance_date) > range[1] || day(s.last_performance_date) < range[0]) continue; // no date: sold by someone else
      const page = await get(`${R}/whats-on/${s.slug}/performances`), show = page && parseRoxy(page, s, range);
      if (show) out.push(show);
    }
    return out;
  },
};

/** The statement that stores a provider's row, as the Worker's own cron does (src/providers/index.ts). */
export function rowSql(row: string, shows: Show[], at: Date): string {
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`; // SQLite's only escape inside a string
  const sql = `INSERT INTO daily (name, fetched_at, body) VALUES (${q(row)}, ${q(at.toISOString())}, ${q(JSON.stringify(shows))}) ON CONFLICT (name) DO UPDATE SET fetched_at = excluded.fetched_at, body = excluded.body;`;
  if (new TextEncoder().encode(sql).length > 100_000) throw new Error(`${row}: over D1's 100 KB per statement`);
  return sql;
}

if ((import.meta as { main?: boolean }).main) {
  // shortcut: getBuiltinModule, not `import 'node:fs'`, because tsc type-checks this file with Workers types only
  const proc = (globalThis as unknown as { process: { argv: string[]; exitCode?: number; getBuiltinModule(m: string): { writeFileSync(p: string, d: string): void } } }).process;
  const file = proc.argv[2];
  if (!file) throw new Error('usage: node scripts/stage.ts <out.sql>');
  const once = async (url: string) => {
    await new Promise((r) => setTimeout(r, 3_000));
    return fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) }).catch((e: Error) => e);
  };
  const get: Get = async (url) => {
    let res = await once(url);
    if (res instanceof Error || res.status >= 500) res = await once(url); // one more try; never after a 403, which means stop
    if (res instanceof Error) throw new Error(`${url}: ${res.message}`);
    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.text();
  };
  const now = new Date(), range = dateRange(now);
  const sql = await Promise.all(Object.entries(SITES).map(async ([row, read]) => {
    try {
      const shows = await read(get, range);
      console.log(`ok   ${row}: ${shows.length} shows, ${shows.reduce((n, s) => n + s.times.length, 0)} times, ${range.join(' to ')}`);
      return rowSql(row, shows, now);
    } catch (e) {
      console.log(`FAIL ${row}: ${(e as Error).message}`);
      proc.exitCode = 1; // the others are still written
      return '';
    }
  }));
  if (sql.some(Boolean)) proc.getBuiltinModule('node:fs').writeFileSync(file, sql.filter(Boolean).join('\n') + '\n');
}
