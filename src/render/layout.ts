import { html, raw, type Raw } from '../html';

export const SITE = 'https://elfe.cc';

export interface LayoutProps { title: string; description: string; path: string; jsonLd: object[]; body: Raw }

const ldScript = (o: object) => raw(`<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`);

export function layout(p: LayoutProps): string {
  return '<!doctype html>' + html`<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${p.title}</title>
<meta name="description" content="${p.description}">
<link rel="canonical" href="${SITE + p.path}">
<meta name="theme-color" content="#F0F9FF" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0B1220" media="(prefers-color-scheme: dark)">
<link rel="preload" href="/fonts/jetbrains-mono-latin-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/app.css">
${p.jsonLd.map(ldScript)}
</head>
<body>
<div class="wrap">
<header class="site-header">
  <a class="brand" href="/">elfe</a>
  <p class="tagline">Edinburgh Leisure's timetable, minus the suffering.</p>
</header>
<main id="main">
${p.body}
</main>
<footer class="site-footer">
  <p>Unofficial. Not affiliated with Edinburgh Leisure.</p>
  <p>Times and spaces come from Edinburgh Leisure's public timetable. Book on their site. <a href="/venues">Venues</a> · <a href="/about">About</a></p>
</footer>
</div>
</body>
</html>`;
}
