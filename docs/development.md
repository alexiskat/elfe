# Developing elfe

What the app is for: [README](../README.md).

## How it works

```text
browser ──► Cloudflare Worker (src/worker.ts) ──► Edinburgh Leisure's public timetable API
                 │  renders HTML on the server       /wp-json/el/v1/timetable/{date,initial}
                 │  ──► their booking site (GladstoneGo): live spaces
                 │  caches each day's sessions ~10 min (Cache API)
                 │  ──► other providers (src/providers): Midlothian Snowsports, The Climbing Hangar, Alien Rock, Eden Rock
                 ├─ static files: public/ (app.css, app.js, fonts)
                 └─ D1 database: anonymous daily click counts, other providers' daily data (migrations/)
```

- Data is fetched only when someone is looking, so what you see is at most about 15 minutes old: after 10 minutes the old copy is still shown for up to 5 more while a new one is fetched.
- No cookies, no accounts and no personal data: click counts are one daily total per button.
- Other providers each pick how their data stays fresh ([ADR 0001](adr/0001-data-freshness-per-provider.md)): the Hillend ski slope's timetable, Oriam's classes and AquaDash (Roller) are cached 10 minutes like Edinburgh Leisure's; its ski courses, The Climbing Hangar's weekly timetable Alien Rock's events (Bookwhen) EICA Ratho's climbing sessions and Craiglockhart's golf simulator and pickleball courses (Roller) are fetched by daily crons (05:00, 05:30 and 05:45 UTC) into D1; Eden Rock's classes are a weekly snapshot in the repo (`scripts/eden.ts`, like `venues.json`); climbing walls and soft plays that only publish opening hours are hand-kept in `src/providers/hours.ts`, and team sports that only publish a weekly slot on a web page in `src/providers/teams.ts` (ASN Soft Play: `softplay.ts`); theatres and cinemas need a page per show, so a daily GitHub job (`scripts/stage.ts`) writes them into D1. Words used for all this: [GLOSSARY.md](../GLOSSARY.md).
- Lessons & coaching (`/lessons`) come from a different system, their Course Pro booking site: one public request (`/api/booking/all-classes`) lists every termly class with its weekday, time and spaces, cached 5 minutes. If it fails, the last good copy (up to a day old) is shown as stale.

| Path | Role |
|---|---|
| `src/worker.ts` | Routes: pages, `/_data/day/{date}`, `/_data/daily` (daily data ages), `/_frag/...` fragments, `/cal/...` calendar files, sitemap |
| `src/data.ts` | Fetches the upstream timetable per venue and day |
| `src/booking.ts` | Live spaces for Edinburgh Leisure's sessions, from their booking site (GladstoneGo), as the timetable's own counts can be out of date |
| `src/cache.ts` | Cache and refresh: one cache entry per key, fresh for N minutes, last good copy after a failure, and every rule about failures. Every timetable and lesson list uses it |
| `src/slack.ts` | Posts an alert to Slack #elfe when a daily refresh fails or a provider answers 403, at most hourly per provider, or the booking site stops giving spaces (secret `SLACK_WEBHOOK_URL`, [ci.md](ci.md)) |
| `src/normalise.ts` | Turns their raw slots into sessions: times, spaces, Book and Details links |
| `src/providers/` | Other providers: `live.ts` (live timetables, cached 10 minutes via `cache.ts`), `snow.ts` (Midlothian Snowsports timetable and courses), `oriam.ts` (Oriam's classes), `aquadash.ts` (AquaDash at the Royal Commonwealth Pool), `hangar.ts` (Climbing Hangar's weekly timetable), `bookwhen.ts` (Alien Rock's events), `eica.ts` (climbing sessions at EICA Ratho), `craiglockhart.ts` (golf simulator, pickleball courses), `roller.ts` (the Roller requests those two share), `eden.ts` + `eden.json` (Eden Rock's classes, snapshot from `scripts/eden.ts`), `hours.ts` (hand-kept opening hours), `teams.ts` and `softplay.ts` (hand-kept weekly sessions), `stage.ts` (theatres and cinemas) and `museums.ts` (museums and galleries), from the rows `scripts/stage.ts` writes, `provider.ts` (what each provider declares), `page.ts` (HTML fetch for the cron), `index.ts` (the registry: `PROVIDERS`, which ones a view needs and their cost, the daily cron and reads) |
| `src/upstream.ts` | Every request to another site: timeout, user agent, why it failed in the log, and no more requests to a site that answered 403 |
| `src/render/open.ts` | The "Turn up while open" row: hours-only venues above a day's sessions |
| `src/venues-other.json` | Other providers' venues, hand-kept (ids from 900001) |
| `src/coaching.ts` | Fetches and caches coaching classes from Course Pro and turns them into lessons (sport, age group, day, time, spaces); drops teacher data |
| `src/view.ts`, `src/filter.ts` | Parse the URL into filters; which sessions match |
| `src/render/` | HTML: layout, pages, results list |
| `src/venues.json` | Venue list, rebuilt weekly by `scripts/venues.ts` |
| `public/` | CSS, browser JS, fonts, icons |
| `scripts/` | Smoke check, link check, venue rebuild, upstream contract |

## Run it locally

With [mise](https://mise.jdx.dev): `mise install && mise run setup` installs Node and the tools in `mise.toml`, the dependencies, the local database and the git hooks. `mise run check` runs every check in `.pre-commit-config.yaml`.

Without mise, you need Node 24+:

```sh
npm ci
npm run db:local   # create the local click-count database
npm run dev        # wrangler dev, on http://localhost:8787
```

`overrides.ws` in `package.json` replaces the vulnerable `ws` that wrangler pins exactly (GHSA-25qv-j4h4-x525, GHSA-w7p6-25gg-jppr). Remove it once `npm audit` stays clean without it.

The daily cron fills other providers' data (Climbing Hangar sessions, Alien Rock events, EICA Ratho climbing, Craiglockhart extras, ski courses). Locally it never runs by itself, and elfe does the work itself (no `elfe-daily`): start `npx wrangler dev --test-scheduled`, then open `/__scheduled?cron=0+5+*+*+*` (Hangar, Alien Rock, Craiglockhart), `/__scheduled?cron=30+5+*+*+*` (ski courses) and `/__scheduled?cron=45+5+*+*+*` (EICA Ratho) once. Theatres and cinemas: `node scripts/stage.ts /tmp/stage.sql` (~6 min), then `npx wrangler d1 execute elfe --local --file /tmp/stage.sql`.

```sh
npm test           # vitest
npm run typecheck  # tsc
```

## Deploys and scheduled jobs

Pushing to `main` runs the checks, then deploys to Cloudflare with `wrangler deploy` (`.github/workflows/ci.yml`; more in [ci.md](ci.md)).

| Workflow | When | What |
|---|---|---|
| `smoke` | every 6 hours | elfe.cc is up and showing sessions and lessons, and the timetable and coaching APIs still have the fields we read. Opens a `smoke` issue on failure. |
| `links` | Mondays 06:53 UTC | Every Details link this week still opens a page. Opens a `links` issue on a 404; fix by adding the post id to `DEAD_POSTS` in `src/normalise.ts`. |
| `stage` | daily 04:23 UTC | Reads this week's theatre and film times and museum events, and stores them in D1. |
| `venues` | Mondays 05:41 UTC | Rebuilds `src/venues.json` and opens a PR if it changed. |
| `ai-triage` | Mondays 07:07 UTC | Only while a `smoke` issue is open: Claude proposes a fix on the issue. |
| `claude-review`, `claude` | on PRs, and on `@claude` from the owner or collaborators | Code review, and Claude Code on request. |

Times are UTC. `npm run stats` shows the last 7 days of click counts from production.
