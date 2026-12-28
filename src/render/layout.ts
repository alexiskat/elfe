import { html, raw, type Raw } from '../html';
import { icons } from '../icons';
import { londonDate } from '../time';
import { isChristmas, XMAS_BAUBLE, XMAS_CSS, XMAS_HEADER, XMAS_SNOW, XMAS_SNOWMAN } from './xmas';

export const SITE = 'https://elfe.cc';

export interface LayoutProps { title: string; description: string; path: string; jsonLd: object[]; body: Raw; noindex?: boolean; status?: string }

const ldScript = (o: object) => raw(`<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`);

// Dark is the default. A saved "light" choice is applied before the stylesheet loads, so there's no flash.
const THEME_BOOT = raw(`<script>try{if(localStorage.getItem('elfe.theme')==='light'){document.documentElement.dataset.theme='light';document.querySelector('meta[name=theme-color]').content='#F0F9FF'}}catch(e){}</script>`);

// Saved filters (app.js "Save filters"): arriving at the bare front page, or bare /lessons, from outside elfe opens it
// with that page's own saved filters instead. Links inside elfe (Clear filters, the logo) still reach the defaults.
// Exported for test/render.test.ts.
export const SAVED_BOOT_JS = `try{var p=location.pathname,k={'/':'elfe.saved','/lessons':'elfe.saved.lessons'}[p],s=k&&localStorage.getItem(k);if(s&&!location.search&&!(document.referrer&&document.referrer.indexOf(location.origin+'/')===0))location.replace(p+'?'+s)}catch(e){}`;
const SAVED_BOOT = raw(`<script>${SAVED_BOOT_JS}</script>`);

export function layout(p: LayoutProps): string {
  const xmas = isChristmas(londonDate(new Date()));
  const x = (r: Raw) => (xmas ? r : '');
  const cur = (b: boolean) => (b ? raw(' aria-current="page"') : '');
  const timetable = !['/lessons', '/venues', '/about', '/sources', '/404'].includes(p.path);
  return '<!doctype html>' + html`<html lang="en-GB" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title}</title>
<meta name="description" content="${p.description}">
${p.noindex ? raw('<meta name="robots" content="noindex">') : ''}
<link rel="canonical" href="${SITE + p.path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="elfe">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${p.title}">
<meta property="og:description" content="${p.description}">
<meta property="og:url" content="${SITE + p.path}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="elfe: what's on in Edinburgh today, with live spaces">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0B1220">
${THEME_BOOT}
${SAVED_BOOT}
<link rel="preload" href="/fonts/inter-latin-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/jetbrains-mono-latin-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/app.css">
${x(XMAS_CSS)}
${p.jsonLd.map(ldScript)}
</head>
<body>
${x(XMAS_SNOW)}
<div class="skyline" aria-hidden="true"></div>
<div class="wrap">
<header class="site-header">
  <a class="brand" href="/">elfe${x(XMAS_BAUBLE)}</a>
  ${p.status !== undefined ? html`<p class="status" data-status>${p.status}</p>` : ''}
  <nav class="switcher" aria-label="Sections"><a href="/"${cur(timetable)}>Timetable</a><a href="/lessons"${cur(p.path === '/lessons')}>Lessons &amp; coaching</a></nav>
  <button class="theme-toggle" type="button" aria-label="Switch to light theme" hidden>${raw(icons.sun)}${raw(icons.moon)}</button>
  <p class="tagline">Edinburgh's timetables, minus the suffering.</p>
  ${x(XMAS_HEADER)}
</header>
<main id="main">
${p.body}
</main>
<footer class="site-footer">
  <p>${p.path === '/lessons' ? "Classes and spaces come from Edinburgh Leisure's and Midlothian Council's booking systems." : "Times and spaces come from each venue's own timetable or booking system."} Book on their site. elfe isn't affiliated with Edinburgh Leisure, Midlothian Council, Oriam or the climbing walls, clubs, theatres and cinemas it lists. <a href="/venues">Venues</a> · <a href="/sources">Data sources</a> · <a href="/about">About</a></p>
  ${x(XMAS_SNOWMAN)}
</footer>
</div>
<script type="module" src="/app.js"></script>
</body>
</html>`;
}
