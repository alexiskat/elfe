# elfe

Edinburgh Leisure timetable viewer at elfe.cc: Cloudflare Worker, server-rendered HTML, TypeScript.
What it does: README.md. File map and local setup: docs/development.md. Workflows and secrets: docs/ci.md.

## Public repo: security first

This repo is public. Every commit, branch, issue, PR and comment can be read by anyone, and stays in git history even after it's deleted.

- Never commit secrets (tokens, API keys, `.env`, `.dev.vars`), personal data (names, emails, phone numbers, locations) or screenshots and logs that show them. Secrets live in GitHub Actions secrets and Cloudflare (see docs/ci.md).
- Run `git diff --staged` before every commit and check for the above. If a secret is ever pushed, treat it as leaked: revoke it first, then clean up history.
- Security is a requirement, not a nice-to-have: escape everything from upstream, keep workflow actions pinned to SHAs and permissions minimal, and never use `pull_request_target`.

## Commands

```sh
npm ci && npm run db:local    # first run: deps + local click-count database
npm test                      # vitest, all of it, ~1s
npm run typecheck             # tsc --noEmit (covers src/ and test/, and scripts/ the tests import)
npm run dev -- --port 8799    # wrangler dev; default port is 8787
actionlint .github/workflows/<file>.yml
mise run check                # every pre-commit hook on all files (secrets, lint, typecheck, tests)
node scripts/smoke.ts         # live site + upstream API contract
node scripts/links.ts         # every Details link this week (~7 min, paced on purpose)
node scripts/bus.ts           # bus routes near each venue vs bustimes.org (~30 s)
```

## Workflow

- Pushing to `main` deploys to production (`ci.yml`). Work on a branch and open a PR to `main`.
- Check `gh pr view <n> --json state` before pushing more commits to a PR: once merged, they need a new branch from `main` and a new PR. GitHub deletes merged branches itself.
- Each deploy builds its own commit, not the latest `main`: merge two PRs back to back and the older one's deploy can finish last and go live. Merge one, wait for its deploy, then the next; or re-run the newest run's `deploy` job.
- Rebuild the social preview after changing `scripts/og-image.html`: the Chrome command in that file's first comment writes `public/og.png`.

## Gotchas

- **Upstream rate limit:** Edinburgh Leisure's firewall answers 403 after ~10 quick requests. Space requests ≥3s; a 403 is throttling, not a missing page. Each failed request logs `elfe: upstream failed: <cause>: <url>` (`src/upstream.ts`, which every request to another site goes through; after a 403 that page load stops asking the site): Cloudflare → Workers → elfe → Observability shows why a "Couldn't reach" banner appeared. A 403 from any provider also posts to Slack #elfe, once an hour per provider (`alertBlocked`, `src/slack.ts`): add a new provider's host to `HOSTS` there. Never add a bare `fetch` to a provider: use `ask`/`askJson`. `fillPending` (`public/app.js`) loads later days one at a time on purpose; after a blocked day it sends `x-blocked`, and the server then asks one venue before the rest (as any retry does). A blocked week: 22 calls, was 119.
- **Details links:** `active_in_time` (drop-in) post ids mostly 404 upstream, so `src/normalise.ts` links those, and ids in `DEAD_POSTS`, to the venue page. A `links` issue from the weekly check means: add the id to `DEAD_POSTS`.
- **Times:** `gladstone` slot times are UTC, `active_in_time` are London local (`normalise.ts`).
- **Restriction tags:** some titles hide who a session is for ("Swimming" = `activity_name` "Women Ad Only Swim 15:30"). `restriction()` in `normalise.ts` reads `activity_name` into "Women only" / "Men only" / "Adults only" (women first; men and adults need "only", since "Adult Beg 1" is a level; both women and men → no tag; no tag if the title already says it). `activity_name` is a staff label, sometimes wrong: keyword-match it, never show it.
- **Class names:** under umbrella titles in `UMBRELLAS` (`normalise.ts`: Social Sports, Yoga, Cycling…) the card shows the class from `activity_name` as `sub` ("Pickleball Wed 10:00" → "Pickleball"; the day can be glued on: "Mon18:25"). Hand-kept list, as labels can be wrong; no `sub` if it repeats the title. Add a title there to cover it.
- **Free-plan budget:** ≤50 subrequests (fetch, Cache API, D1, Slack, and `waitUntil` work) per request; `test/budget.test.ts` enforces it cold, refreshing and blocked. Costs are worst cases with every load failing: `elCost` (`src/data.ts`) and each provider's `cost`/`dayCost`; change a loader, change its cost. `/weekend/swim` is at exactly 50: another live swim source there drops the server from two days to one. One venue over several days (`venueDays`, `src/data.ts`) takes one `/timetable/initial` call for the whole week, except today: that call leaves out some of today's classes still to come, so today keeps its own `/date` call.
- **Data cache:** day data is cached 10 min, then served up to 5 min more while one request refreshes it after its response (`oldMs`, `src/cache.ts`; that refresh spends the same 50 subrequests). A venue that failed is asked again by itself after 1 min; while one has nothing to show, visitors wait for that retry instead of getting the old copy. All failure rules live in `src/cache.ts`. Keep these true: a failure never overwrites a better copy; a copy with a blank venue isn't served past the retry minute (except one or two venues that keep failing); visitors share a `busy` load, never start a second; "Updated" is the sessions' real age, or nothing. A `normalise.ts` change can take that long to show, locally and live.
- **Testing cache changes:** test timelines, not single calls: cold, just expired, blocked then recovered, overlapping visitors, a load that dies, entries the live version wrote. Fake the clock, and pass `waitUntil` or background refreshes never run. Cache API has no locks: two visitors in the same instant can both load.
- **Escaping:** the `html` tag escapes interpolated values (`'` → `&#39;`) but not literal template text. Tests must match what's actually emitted.
- **Search box:** runs only in the browser (`matchesText` in `public/core.js`, over the card's `data-*`): title, venue, room, `tag`, `sub`. Both sides are folded: lower case, no punctuation, so "rpm" finds "R.P.M.". A new searchable field needs a `data-*` attribute in `render/list.ts`.
- **Find a venue** (the box in the venue dropdown, both pages): `findNames` in `public/core.js`, browser only. Exact spelling wins; typos are only forgiven when nothing matches exactly. The input has no `name`, so it never reaches the URL. Its wiring in `public/app.js` is tested in `test/venue-find.test.ts`, which runs the real script on a rendered page (happy-dom, dev only): copy that setup to test other `app.js` behaviour.
- **Scripts imported by tests** (e.g. `scripts/links.ts`) guard their run code with `import.meta.main` (Node ≥24.2).
- **Colours:** type colours (`--color-swim/fitness/gym/golf`) and the restriction badge (`--color-restrict`, blue) must stay distinct from the spaces badges (`--color-ok/low/full`). `--color-restrict` equals `--sport-badminton` on purpose: sport colours only show on /lessons, where the badge never renders. No orange badges: in light theme it's next to `--color-low`. Light-theme values need ≥4.5:1 on white.
- **`hidden`:** there's no global `[hidden]` rule, and `.chip` (like other classes) sets `display`, which beats the attribute. An element with such a class that you hide needs its own `.x[hidden] { display: none; }`.
- **Lessons:** coaching classes come from Course Pro (`src/coaching.ts`), not the timetable API. 14 sports (`SPORTS`), more than fit one row: they sit in a scrolling rail with a "+N more" pill. Day 0 = Sunday; times are minutes after midnight, local. `spaces: null` = no class size set, so full/not full is unknown.
- **Teachers:** Course Pro sends teacher names and ids; never store, cache, log or show them (the repo is public too).
- **Bus routes and areas** are hand-kept: routes in `src/bus.json`, areas in `AREAS` (`src/venues.ts`). A `bus` issue from the monthly check means: update that venue in `src/bus.json`. A new venue needs an area (`test/venues.test.ts` fails otherwise).
- **Term dates** are hard-coded in the TERMS constant: update them by hand each term.
- **Seasonal:** Christmas decorations render only 1 Dec – 6 Jan, London date (`src/render/xmas.ts`, `public/xmas.css`).
- **Activities** (Swim, Gym, … Golf) live in one list, `ACTIVITIES` in `src/activities.ts`: chip label, icon, heading noun, category, whether "All" includes it. A new Activity is one entry there plus its colours and `.kind--<id>` rule in `public/app.css` (`test/activities.test.ts` checks them). Kids is a filter, not an Activity.
- **Other providers** (`src/providers/`, ADR `docs/adr/0001`): ski slope live via Legend (session cookie, then POST); Oriam's classes live via GladstoneGo (anonymous `Jwt` cookie from `/api/samlauthentication/anonymous`, `X-Use-Sso: 1`; classes only, not court/pitch hire, which `NOT_CLASS` in `oriam.ts` picks out by name); AquaDash live via Roller (`aquadash.ts`: one request per day shown, so it declares `dayCost`; its venue is Edinburgh Leisure's Royal Commonwealth Pool, so it's not in `venues-other.json`, and it isn't in their timetable API); ski courses, the Climbing Hangar's week and Alien Rock's Bookwhen events via the daily cron into D1 (`daily` table); Eden Rock's classes are a weekly snapshot, `src/providers/eden.json` (`scripts/eden.ts`, `eden.yml` PR); climbing walls' opening hours hand-kept in `hours.ts` with a `checked` date: update hours and date together. Team sports (Team sports chip: walking football, touch rugby, pick-up football) hand-kept the same way in `teams.ts`: link the organiser's page, never a person's email or phone. Their venues are in `src/venues-other.json` with `provider` set; `MAIN_VENUES` excludes them. Legend and Eden Rock's Wix data carry staff names: never store or show them.
- **Theatres and cinemas** (`src/providers/stage.ts`): a daily GitHub job (`scripts/stage.ts`, `stage.yml`) reads a page per show and writes one `daily` row per site; the Worker never asks them. Never fetch INDY's `/graphql` or `/checkout` (Filmhouse, Dominion) or Spektrix (`system.spektrix.com`): robots.txt disallows them. Capital Theatres' own `whats-on.json` lists what's on when. Facts only: never store descriptions, images or cast. The Lyceum's terms ban republishing: don't add it without their permission. Theatre and Film are left out of "All", like Golf; `onlyFor` (`src/providers/index.ts`) gives those venues' pages their one Activity. A Slot's `end` can be '' (running time not published).
- **Adding a provider:** (0) first, fetch its data once from Cloudflare's network: a throwaway Worker run with `wrangler dev --remote` (plain `wrangler dev` fetches from your own connection). Sites behind Cloudflare can block Workers ("Sorry, you have been blocked"; ClubSpark does, so Edinburgh Sports Club's padel courses were removed); if blocked, don't build it. (1) a file in `src/providers/` exporting a `Provider` (`provider.ts`): name, venues, Activities, data method, worst-case cost per page load, and `daily` if the cron fetches it (row, cron run, refresh cost); (2) one line in `PROVIDERS` (`src/providers/index.ts`); (3) its venues in `src/venues-other.json` with an area (`AREAS`) and bus routes (`src/bus.json`); (4) a card on the Data sources page (`render/pages.ts`). Tests fail if a venue has no provider, the name isn't on Data sources, a cost is exceeded, or a cron run passes 50 subrequests. The plan, budget, calendar links, cron and `/_data/daily` follow from the registry.
- **Local cron:** `wrangler dev --test-scheduled`, then `/__scheduled?cron=0+5+*+*+*` (Hangar, Alien Rock) and `?cron=30+5+*+*+*` (ski courses), or other providers' daily data stays empty. Two crons so each run stays inside the free plan's CPU and subrequest limits (`CRON_SOURCES`).
- **Front page:** `/` defaults to the Swim filter but its title and description describe the whole site, because that's what link previews show.
- **Tone:** one low-key "isn't affiliated with Edinburgh Leisure" line (footer, about page) is enough. Don't add "unofficial" to titles or descriptions.
