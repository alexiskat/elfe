# elfe.cc: Edinburgh Leisure's timetable, minus the suffering

Date: 2026-12-16
Status: approved direction (on-demand fetching, Workers Free); 2026-12-16

## Intent

The official Edinburgh Leisure website is slow and awkward for one common job:
"what's on today or this weekend, near me?", usually a swim or a fitness class.
elfe.cc does that one job fast, on a phone, then sends people to the official
site to book with their existing account.

The tone is affectionate parody of the official site: jokes in the copy, never
in the layout. The speed is the punchline.

## Goals

1. Open elfe.cc on a phone and within about 2 seconds see today's upcoming sessions,
   sorted by start time, with spaces left.
2. Narrow to Today / Tomorrow / Weekend, to Swim / Fitness / Gym / Kids / All,
   and to near me (geolocation) or chosen venues.
3. Every session links to the official site to book or read details.
4. Fully readable by search engines, AI assistants and other bots: content in the
   server-rendered HTML, with structured data, a sitemap, robots.txt and llms.txt.
5. Data no more than about 10 minutes old, fetched from their API only when someone is
   actually using elfe.
7. Runs on the Cloudflare **Workers Free** plan (the owner's decision: no monthly cost).
6. Every deploy goes through CI/CD (GitHub Actions to Cloudflare). No manual deploys.

## Non-goals (v1)

- Booking, accounts, logins, payments. elfe never touches a user's Edinburgh Leisure account.
- Memberships, prices, courses and coaching sign-ups, holiday camps.
- Showing venue notices (`site_message`, for example "pool hoist out of order"). Useful, but later.
- Per-activity-group pages (for example `/classes/yoga`). Later, once the category pages work.
- Preview deployments per PR.
- Analytics. If wanted later, Cloudflare Web Analytics, which uses no cookies.

## Anti-goals (failure even if it works)

- Looking or sounding like the official site: no Edinburgh Leisure logo, colours or
  imagery, and no "official" wording. A clear "Unofficial, not affiliated" line in the footer.
- False or mean claims about Edinburgh Leisure. The parody is about the interface only.
- Hammering their servers, or calling them when nobody is using elfe. Calls happen only on a
  visitor's request, at most once per venue per day per 10 minutes in each Cloudflare data centre.
  Everything else is served from our cache.
- A page that is blank without JavaScript.
- Jokes that get in the way of finding a session.

## Data source (verified 2026-12-16)

The public WordPress API that powers the timetable on www.edinburghleisure.co.uk.
It needs no auth and sends `Access-Control-Allow-Origin`, but we only call it server-side.

| Need | Call | Notes |
|---|---|---|
| One venue, one day | `GET https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable/date?post_id={venuePostId}&date=YYYY-MM-DD` | Returns `{date, slots:[…]}` for the whole day, past sessions included. About 10–30 KB, 0.3–0.5 s. Used for the all-venue pages. |
| One venue, 8 days | `GET https://www.edinburghleisure.co.uk/wp-json/el/v1/timetable/initial?post_id={venuePostId}&load_by_venue=false` | Returns `{table:[{date, slots:[…]}]}` for the next 8 days. About 260 KB, 0.3–0.6 s. Used for the venue pages. |
| Venue list | Embedded on each venue page as `<timetable-block :data="…">`, which holds `venues[]` with `id` (post id), `title` and `url`. The per-venue fields are `venue_id` (for example `RCP`), `latitude`, `longitude`, `address_line_*`, `postcode` and `telephone`. | 29 venues. They change rarely. |

The horizon is 8 days. Day 9 onwards returns empty slots.

Slot fields used: `id`, `title`, `subtitle`, `post_id` (the activity page),
`activityGroupName`, `venuePostId`, `venue` (code), `venue_name`, `location_name`,
`activity_id`, `start_time`, `end_time`, `capacity`, `availability`,
`slot_reference.StartDateTime`, `data_source`, `activity_instructor`, `category[]`
(`{id,name,slug}`), and `roller_checkout.checkout_link`.

Rules (copied from how their own frontend behaves, in `frontend.js`):

- **Times:** when `data_source === "gladstone"`, `start_time` and `end_time` are UTC.
  Parse as `"YYYY-MM-DD HH:MM:SS"` plus `Z`. Any other source is already Europe/London
  local time. Always display in Europe/London. This matters in summer (BST).
- **Spaces:** `availability <= 0` means "Full". When `capacity === "-1"` it's drop-in,
  so show "Drop in" and no count.
- **Book link:**
  - When `data_source === "gladstone"` and `availability > 0`, link to
    `https://edinburghleisure.gladstonego.cloud/book/calendar/{activity_id}?activityDate={slot_reference.StartDateTime}`.
    This is the exact target of the official site's own "Book Now" button.
  - When `data_source === "roller"`, link to `roller_checkout.checkout_link`.
  - When `data_source === "active_in_time"`, there's no book link, matching the official site.
- **Details link:** always `https://www.edinburghleisure.co.uk/?p={post_id}`.
  It 301-redirects to the official activity page, for example `/activities/tai-chi/`.
- **Exclude** slots whose `activityGroupName` starts with "Pool Closed", and slots whose only
  category is `golf` (about 210 tee times a day, which would drown everything else).

**Measured volume (all 29 venues, 2026-12-16):** 3.5 MB of raw JSON in total. About 500 slots
a day, or about 300 after excluding golf. Of those, per day: fitness about 75–160, pool 40–80,
gym 25–67, kids 6–42, and wellbeing or sports-games under 25.

Category to chip mapping, using `category[].slug`:
`pool` → Swim, `fitness-classes` → Fitness, `gym-cardio` → Gym,
`kids-family` → Kids, and everything → All (including `health-wellbeing`, which has no chip).
A slot can be in several categories. All slugs were verified in the RCP data.
The `active_in_time` slots are drop-in public swims (`capacity: "-1"`, "No need to book").

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A1 | Worker, refreshed every 10 min by a cron job into KV, pages rendered server-side | Calls their API even with no visitors. On the free plan it breaks: one 3.5 MB refresh is far past 10 ms of compute, and per-venue keys would exceed KV's 1,000 writes a day. It would need a D1 database plus a cron that refreshes 2 venues a minute. | Rejected after the owner chose the free plan |
| **A2** | **Worker that fetches on demand when a visitor asks, with a 10-minute cache, rendered server-side** | The first visitor in each 10-minute window, in each data centre, waits about 1 s | **Chosen**: no calls when idle, no database, no cron, and it fits the free plan |
| B | Static site (Astro) rebuilt every 30 min by GitHub Actions | Up to 30 min stale, about 50 deploys a day | Rejected |
| C | Astro in SSR mode on the Worker | More dependencies and a build step for 4 page types | Rejected |

## Architecture (approach A2)

```
 Browser / Googlebot / ClaudeBot
        │  GET /weekend/swim
        ▼
 Worker.fetch (page route) ──► for each day in the window:
        │                         SELF.fetch("/_data/day/2026-12-19")   ← service binding to itself,
        │                                                                  a new invocation with its own limits
        │                    ┌──────────── Worker.fetch (/_data/day/{date}) ─────────────┐
        │                    │ Cache API hit (≤10 min old)? → return it                    │
        │                    │ miss → fetch 29 venues (date endpoint, 6 at a time),        │
        │                    │        normalise, filter, sort → compact day JSON           │
        │                    │        → cache.put (10 min) + cache.put "last good" (24 h)   │
        │                    └─────────────────────────────────────────────────────────────┘
        ▼
 filter (window time, category) → render HTML (Cache-Control: public, max-age=60)

 public/ (CSS, JS, fonts, icons) ◄── Workers Static Assets (no Worker invocation)
```

- **Stack:** one TypeScript Cloudflare Worker on the **Workers Free plan**, with Workers Static Assets. No framework, Wrangler and Vitest.
- **Why each day is its own internal request:** the free plan allows 50 outgoing calls per invocation.
  - One day across all venues takes 29 calls, so the weekend (58) can't be done in one invocation.
  - A service binding to itself (`services: [{binding: "SELF", service: "elfe"}]`) gives each day its own invocation and its own budget of 50 calls and 10 ms CPU.
- **Venue pages** (`/venues/{slug}`, `/venues/{slug}/{chip}`) use `/_data/venue/{postId}`.
  - That makes 1 call to the 8-day `initial` endpoint, then the same normalise step, cached for 10 minutes.
- **Measured compute** (Node, 2026-12-16): building "all venues today" took about **1 ms** cold (213 slots, 268 KB raw).
  - A busy weekday (about 500 slots, about 650 KB) is estimated at about 3 ms.
  - Both are well inside the free plan's 10 ms.
  - Re-rendering HTML from cached day data takes about 0.3 ms, so HTML isn't cached on the server. Browsers may reuse it for 60 s.
- **Caching:** the Cache API (`caches.default`) is per data centre, which is fine because Edinburgh traffic lands in 1–2 data centres.
  - Cache keys are internal URLs, for example `https://elfe.cc/_data/day/2026-12-19`.
  - TTL is 10 minutes when all venues succeeded. If any venue failed, it's 1 minute, so it retries soon.
- **Failures:**
  - If a venue call fails or times out (4 s), that venue's slots are taken from the "last good" copy of that day when there is one, and the venue is listed in `staleVenues[]`.
  - If every call fails and there's no last good copy, the page says so with a joke and a link to the official timetable.
  - Pages never 500 because their API is down.
- **Venues:** stored in a committed `src/venues.json`, generated by `scripts/venues.ts` from the venue pages' `timetable-block` data.
  - Fields: post id, code, name, slug, address, postcode, latitude, longitude and official URL.
  - The file carries a `shortcut:` note: re-run the script when venues change.
  - The Worker logs a warning when a slot's `venuePostId` is missing from the file.
- **Compact slot shape:**
  `{id, title, group, venueId, room, start, end (ISO UTC), spaces|null, cats[], book?, details, instructor?}`.
  Day JSON is `{date, fetchedAt, slots[], staleVenues[]}`.
- **`/_data/*`** is internal: `noindex` and disallowed in robots.txt. It can be public, since it's just JSON of public timetables.

## Pages and URLs

All pages are server-rendered and complete without JavaScript.

| URL | Content |
|---|---|
| `/` | Today, upcoming sessions across all venues (about 300 cards at most, about 15 KB gzipped) |
| `/tomorrow`, `/weekend` | The same list for that window. Weekend means Saturday and Sunday; on a Sunday it's just today. |
| `/{today\|tomorrow\|weekend}/{chip}` (`swim`, `fitness`, `gym`, `kids`) | Window × category, for example `/today/swim` or `/weekend/fitness`. These are the main search landing pages. |
| `/venues` | Venue list with address, links and map coordinates |
| `/venues/{venue-slug}` | That venue for the next 8 days, grouped by day (at most about 320 cards) |
| `/venues/{venue-slug}/{chip}` | Venue × category for 8 days (for example "swimming at Royal Commonwealth Pool") |

There are no 8-day all-venue category pages: fitness alone would be about 1,000 cards.
The longest list is about 300 cards, so there's no pagination.
| `/about` | What this is, the joke, the unofficial disclaimer, the data source and freshness |
| `/sitemap.xml`, `/robots.txt`, `/llms.txt` | Generated |

Day and category chips are both plain links to the server-rendered URLs above, so every
view, including "swimming today", is a real, shareable and indexable page. JavaScript
only adds "near me" (distance sorting and badges) and the remembered venue filter, and
both sync to the query string (`?near=1`, `?v=RCP,LVSC`) so links and the back button
still work.

## Interaction (phone first)

```
┌───────────────────────────────────┐
│ elfe                              │
│ Edinburgh Leisure's timetable,    │
│ minus the suffering.              │
│ [Today] [Tomorrow] [Weekend]      │  ← links
│ [Swim] [Fitness] [Gym] [Kids] [All]│ ← client-side filter, sticky on scroll
│ ◉ Near me   ▾ or pick venues      │
│───────────────────────────────────│
│ 18:30–19:15  Lane swim 25m        │
│ Royal Commonwealth Pool · 1.2 km  │
│ 12 spaces left          [Book →]  │
└───────────────────────────────────┘
```

- **Default:** sessions that have already started are hidden on Today. Sorted by start time.
- **Near me:** the browser's geolocation runs only on a tap, never on load.
  - Distances are computed on the phone (haversine against the `data-lat`/`data-lng`
    of each card's venue), and nothing is sent to the server.
  - Results sort by time, and venues within 3 km get a "near you" badge.
  - "Nearest venues first" is a second sort option.
- **Pick venues:** a multi-select sheet, remembered in `localStorage`.
- **Card:**
  - Time range, title, venue and room, spaces ("12 spaces left", "Full", "Drop in").
  - The primary button is **Book**; when there's no book link it's Details only.
    A secondary **Details** text link goes to the official activity page.
  - External links open in a new tab with `rel="noopener"`.
- **Empty state:** a joke plus a way out, for example: "Nothing left today. Even the pool's gone home. See tomorrow →"
- **Freshness:** a footer line, "Updated 4 min ago", from `fetchedAt`. If any venue is in
  `staleVenues`, a small banner names it ("Couldn't reach Leith Victoria, so its times may be out of date").

## Visual design (from ui-ux-pro-max, `--design-system`, 2026-12-16)

- **Style:** Minimalism and Swiss: clean, high contrast, grid-based, sans-serif.
- **Colours** (as CSS variables), with light and dark modes:

  | Role | Colour | Variable |
  |---|---|---|
  | primary | #2563EB | `--color-primary` |
  | available | #059669 | `--color-secondary` |
  | full / accent | #DC2626 | `--color-accent` |
  | background | #F0F9FF | |
  | foreground | #0F172A | |
  | muted foreground | #475569 | |
  | border | #E4ECFC | |

  Dark mode values come from `--tokens css`.
- **One filter page (owner 2026-12-16, replaces /find):** `/` defaults to today + swimming. Seven multi-select day pills plus a Weekend shortcut; activity pills Swim/Fitness/Gym (any-of), Kids (narrows), All; a filter bar with Time (presets, from/until) and Venues (multi, Near me) dropdowns; a text search; heading plus "date · count · active filters" and Clear filters. The indexed paths (`/today`, `/tomorrow`, `/weekend`, `/{window}/{chip}`) open the same page pre-ticked. Filtering is server-side; the form is a plain GET form, and app.js swaps `/_frag/results` in place. The server renders as many days as fit 48 upstream calls (2 days for all venues); the browser loads the rest from `/_frag/day/{date}`, one request each. URL holds the state; any query is noindex.
- **Results:** sortable column headings (a "Sort" row on phones), spaces as badges (green; amber at 3 or fewer; red Full, no Book button), Actions column, "Updated N min ago" in the header.
- **Golf (owner 2026-12-16):** the 6 golf courses are venues (`golf: true`, read from their `timetable-block-activity`). Tee times are titled by holes ("18-hole tee time"), no room. Golf is its own pill and is not part of All (about 210 tee times a day would bury everything else). The 6 courses are fetched one by one, only when golf is picked; the 17 leisure venues stay one cached day.
- **Add to calendar (owner 2026-12-16):** the 📅 button opens a menu: Google Calendar, Outlook.com, Outlook (work or school) — each a redirect from `/cal/{date}/{venueId}/{id}/google|outlook|office` to that service's add-event page, filled in — and Apple Calendar / Windows app, the `.ics` served inline (Safari and iPhone open Calendar directly; other browsers show it as a download). Built from the server's own data. Without JS the button links to the `.ics`.
- **Sessions marked "(Closed)" stay visible (owner 2026-12-16).**
- **Venue pages (2026-12-16):** `/venues/{slug}[/{chip}]` is the same filter page pre-ticked to that venue for the whole week (golf courses: golf), with a venue card above the filters (address, Google Maps link by coordinates, official page; no embedded map) and `SportsActivityLocation`/`GolfCourse` JSON-LD. One upstream call per day (7 per page), each cached like any single-venue day. `/venues` lists the 17 leisure venues and 6 golf courses in two groups; `/about` covers source, freshness, no booking, no cookies, click counts and Web Analytics.
- **Visitor stats (owner 2026-12-16):**
  - *Cloudflare Web Analytics* (cookie-free): the Worker adds the beacon script to full pages when the `CF_BEACON_TOKEN` var holds a 32-hex site token. Empty token = no script (local dev).
  - *Click counts* in D1 (`clicks` table, `migrations/0001_clicks.sql`): the browser beacons `POST /_hit` with `e=book|cal|filter&l=<label>`; the Worker checks the Origin, validates the label (calendar kind, a known filter pill, or a session title ≤ 80 safe characters), and adds 1 to that day's total after responding. No IP, user agent or cookie is stored. One D1 row write per click (free plan: 100k a day). Read with `npm run stats` (last 7 days) or the D1 console.
  - *Deploy:* `.github/workflows/ci.yml` — every push/PR runs typecheck + tests; pushes to `main` then run `wrangler d1 migrations apply elfe --remote` and `wrangler deploy` (one at a time). GitHub secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. The D1 `database_id` and the Web Analytics token (manual JS snippet setup, so no double beacon) are public and live in `wrangler.jsonc`. Custom domains `elfe.cc` + `www.elfe.cc` (www → apex 301 in the Worker); `workers_dev` and preview URLs off.
- **Themes:** dark by default (owner, 2026-12-16). A header toggle switches to light and is remembered on the device. The page stays dark without JavaScript.
- **Computer view (≥1024 px):** a departure-board table, one row per session with time, activity, venue, room, spaces and book. Phones keep cards. Same HTML for both.
- **Type:** JetBrains Mono throughout (owner request, 2026-12-16): a timetable that reads like a departure board, with times lining up in columns. Body text 15 px (monospace runs wide), line height 1.55.
  - Self-hosted woff2 subsets, not Google Fonts, to save a round trip and avoid a third-party request.
  - Body text is 16 px with line height 1.5.
- **Icons:** inline SVG (Lucide). No emoji as icons.
- **Motion:** CSS transitions only, 150–250 ms, respecting `prefers-reduced-motion`.
  No GSAP and no scroll-reveal (content must not start invisible).
- **Rules from the skill's priority table:**
  - Contrast of at least 4.5:1, visible focus rings, and tap targets of at least 44×44 px.
  - The viewport meta tag doesn't disable zoom, there's no horizontal scroll,
    and layout space is reserved (CLS < 0.1).
- **Not used:** the generator's "Funnel" landing pattern. It's a sales page pattern, and this is a tool.
- During implementation, persist the system with `--persist --output-dir <repo>` to
  `design-system/elfe/MASTER.md`, and run the skill's pre-delivery checklist before release.

**Performance budget:** home page HTML under 60 KB gzipped, JS under 10 KB, CSS under 15 KB,
and LCP under 1.5 s on a mid-range phone over 4G.

## Search engines, AI assistants and bots

- **Per page:** a unique `<title>` and meta description
  (for example "Swimming at Royal Commonwealth Pool today: times and spaces | elfe"),
  a canonical URL, Open Graph and Twitter tags, `lang="en-GB"`, and semantic HTML
  (`<main>`, `<h1>`, a `<time datetime>` per session).
- **Structured data (JSON-LD):**
  - `WebSite` on the home page.
  - `SportsActivityLocation` on venue pages, with address and geo.
  - An `ItemList` of `Event`s on list pages, with name, startDate, endDate,
    location and an `offers.url` pointing to the official booking link.
  - Capped at 50 events per page.
- **`robots.txt`:** allows everything, including GPTBot, ClaudeBot and PerplexityBot,
  and points to the sitemap.
  - Cloudflare's "Block AI bots" and managed robots.txt settings must be off for elfe.cc. That's a one-off dashboard check.
- **`llms.txt`:** what elfe is, the URL patterns, the freshness and the disclaimer.
- **`sitemap.xml`:** every window, window × category, venue and venue × category URL,
  with `lastmod` set to the last refresh.
- **`www.elfe.cc`** 301-redirects to `elfe.cc`.
- **As built (Task 10, 2026-12-16):** `robots.txt`, `sitemap.xml` and `llms.txt` are generated by the Worker (`src/seo.ts`). robots.txt names 15 AI crawlers in their own group (repeating the `/_frag/`, `/_data/`, `/_hit`, `/cal/` disallows, since a bot obeys only its most specific group) and carries `Content-Signal: search=yes, ai-input=yes, ai-train=yes`. The sitemap lists `/`, the path views (not `/today/swim`, which 301s to `/`), `/venues`, each venue and `/about`; `lastmod` is today's date on timetable and venue pages only. Every page has Open Graph and Twitter tags with a static `public/og.png` (source: `scripts/og-image.html`). Any `/_*` or `/cal/*` response gets `X-Robots-Tag: noindex`. Event JSON-LD on list pages is not built yet.

## Deployment (CI/CD)

- **Repo:** `github.com/alexiskat/elfe`.
- **GitHub Actions:**
  - `ci.yml`, on every PR and push: install, typecheck, test.
  - `deploy.yml`, on push to `main` after tests pass:
    1. `cloudflare/wrangler-action` runs `wrangler deploy`.
    2. A smoke test runs `curl https://elfe.cc/` and checks for a 200 and `<h1>`.
- **Secrets:** `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The user creates these once. The token needs the "Edit Cloudflare Workers" template scoped to the account and the elfe.cc zone, which covers Workers Scripts, Routes, custom domains and DNS for them.
- **Domains:** `wrangler.jsonc` declares `routes: [{pattern: "elfe.cc", custom_domain: true}, {pattern: "www.elfe.cc", custom_domain: true}]`. Wrangler then creates the DNS records, so nothing is set by hand in the DNS screen.
- There's no KV, no D1 and no cron, so the only one-off setup is the API token. Cache API and service bindings need no setup.
- **No manual `wrangler deploy` from laptops.** Local development uses `wrangler dev`.

## Testing

- **Vitest unit tests on pure functions, using recorded fixtures** (real API responses saved under `test/fixtures/`):
  - Normalising, including the timezone rule in BST and GMT, "Pool Closed" exclusion,
    drop-in and full, and book-link selection by `data_source`.
  - Window selection (today, tomorrow, weekend; Sunday edge case).
  - Rendering: the right `<h1>` and title, JSON-LD that parses, and HTML that's complete without JS.
  - Day data: a cache hit makes no venue calls, a miss makes exactly 29, one failed venue
    falls back to last good and is listed in `staleVenues`, and total failure renders the
    "their site is down" page with a 200.
  - Weekend composition: 2 `SELF` calls, never more than 50 outgoing calls in one invocation.
- **Post-deploy:** the curl smoke test described above.
- **Before release:** the ui-ux-pro-max pre-delivery checklist and a Lighthouse run on mobile.
  Targets: Performance at least 95, Accessibility 100, SEO 100.

## Left to the builder

- File layout inside `src/` and `public/`.
- Exact joke copy, within the tone rules above.
- Whether rendering uses tagged template literals or a tiny helper. No framework.
- The exact cache key layout under `/_data/`.
