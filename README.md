# elfe

Edinburgh Leisure's timetable, minus the suffering. **Live at [elfe.cc](https://elfe.cc).**

What's on today, tomorrow or at the weekend across Edinburgh Leisure's pools, gyms, fitness classes and golf courses, with live spaces, fast, on a phone. Then a **Book** link takes you to their own booking site.

Unofficial. Not affiliated with Edinburgh Leisure.

## What it does

- **Filters:** day (today, the next 6 days, weekend), type (Swim, Fitness, Gym, Golf, Kids), time of day and venue. Every filter is in the URL, so any view can be shared or bookmarked.
- **Results table:** time, activity, venue, room and spaces left (Drop in, *N* spaces left, Full). With more than one type selected, each row is tagged and colour-coded by type.
- **Per session:** **Book** (Edinburgh Leisure's booking page), **Details** (their page for the activity, or the venue's page when theirs is missing) and **Add to calendar** (.ics, Google, Outlook).
- **Also:** type-to-filter, sort by any column, *Near me* distances worked out on the device, venue pages, light and dark themes, and Christmas decorations from 1 Dec to 6 Jan.
- **Works without JavaScript:** pages are rendered on the server; JavaScript only makes the filters live.

## How it works

```text
browser ──► Cloudflare Worker (src/worker.ts) ──► Edinburgh Leisure's public timetable API
                 │  renders HTML on the server       /wp-json/el/v1/timetable/{date,initial}
                 │  caches each day's sessions ~10 min (Cache API)
                 ├─ static files: public/ (app.css, app.js, fonts)
                 └─ D1 database: anonymous daily click counts (migrations/)
```

- Data is fetched only when someone is looking, so what you see is at most about 10 minutes old.
- No cookies, no accounts and no personal data: click counts are one daily total per button.

| Path | Role |
|---|---|
| `src/worker.ts` | Routes: pages, `/_data/day/{date}`, `/_frag/...` fragments, `/cal/...` calendar files, sitemap |
| `src/data.ts` | Fetches and caches the upstream timetable per venue and day |
| `src/normalise.ts` | Turns their raw slots into sessions: times, spaces, Book and Details links |
| `src/view.ts`, `src/filter.ts` | Parse the URL into filters; which sessions match |
| `src/render/` | HTML: layout, pages, results list, Christmas layer |
| `src/venues.json` | Venue list, rebuilt weekly by `scripts/venues.ts` |
| `public/` | CSS, browser JS, fonts, icons |
| `scripts/` | Smoke check, link check, venue rebuild, upstream contract |

## Run it locally

Needs Node 24+.

```sh
npm ci
npm run db:local   # create the local click-count database
npm run dev        # wrangler dev, on http://localhost:8787
```

```sh
npm test           # vitest
npm run typecheck  # tsc
```

## Deploys and scheduled jobs

Pushing to `main` runs the checks, then deploys to Cloudflare with `wrangler deploy` (`.github/workflows/ci.yml`; more in [docs/ci.md](docs/ci.md)).

| Workflow | When | What |
|---|---|---|
| `smoke` | every 6 hours | elfe.cc is up and showing sessions, and the upstream API still has the fields we read. Opens a `smoke` issue on failure. |
| `links` | Mondays 06:53 UTC | Every Details link this week still opens a page. Opens a `links` issue on a 404; fix by adding the post id to `DEAD_POSTS` in `src/normalise.ts`. |
| `venues` | Mondays 05:41 UTC | Rebuilds `src/venues.json` and opens a PR if it changed. |
| `ai-triage` | Mondays 07:07 UTC | Only while a `smoke` issue is open: Claude proposes a fix on the issue. |
| `claude-review`, `claude` | on PRs, and on `@claude` from the owner or collaborators | Code review, and Claude Code on request. |

Times are UTC. `npm run stats` shows the last 7 days of click counts from production.
