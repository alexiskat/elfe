# Developing elfe

What the app is for: [README](../README.md).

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
- Lessons & coaching (`/lessons`) come from a different system, their Course Pro booking site: one public request (`/api/booking/all-classes`) lists every termly class with its weekday, time and spaces, cached 5 minutes. If it fails, the last good copy (up to a day old) is shown as stale.

| Path | Role |
|---|---|
| `src/worker.ts` | Routes: pages, `/_data/day/{date}`, `/_frag/...` fragments, `/cal/...` calendar files, sitemap |
| `src/data.ts` | Fetches and caches the upstream timetable per venue and day |
| `src/normalise.ts` | Turns their raw slots into sessions: times, spaces, Book and Details links |
| `src/coaching.ts` | Fetches and caches coaching classes from Course Pro and turns them into lessons (sport, age group, day, time, spaces); drops teacher data |
| `src/view.ts`, `src/filter.ts` | Parse the URL into filters; which sessions match |
| `src/render/` | HTML: layout, pages, results list, Christmas layer |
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
| `venues` | Mondays 05:41 UTC | Rebuilds `src/venues.json` and opens a PR if it changed. |
| `ai-triage` | Mondays 07:07 UTC | Only while a `smoke` issue is open: Claude proposes a fix on the issue. |
| `claude-review`, `claude` | on PRs, and on `@claude` from the owner or collaborators | Code review, and Claude Code on request. |

Times are UTC. `npm run stats` shows the last 7 days of click counts from production.
