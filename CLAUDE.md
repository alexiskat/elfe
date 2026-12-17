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
```

## Workflow

- Pushing to `main` deploys to production (`ci.yml`). Work on a branch and open a PR to `main`.
- Stacked PR: open it with `--base <parent branch>`; when the parent merges, GitHub moves it to `main` (merged branches auto-delete).
- Rebuild the social preview after changing `scripts/og-image.html`: the Chrome command in that file's first comment writes `public/og.png`.

## Gotchas

- **Upstream rate limit:** Edinburgh Leisure's firewall answers 403 after ~10 quick requests. Space requests ≥3s; a 403 is throttling, not a missing page.
- **Details links:** `active_in_time` (drop-in) post ids mostly 404 upstream, so `src/normalise.ts` links those, and ids in `DEAD_POSTS`, to the venue page. A `links` issue from the weekly check means: add the id to `DEAD_POSTS`.
- **Times:** `gladstone` slot times are UTC, `active_in_time` are London local (`normalise.ts`).
- **Free-plan budget:** ≤50 subrequests (fetch + Cache API) per request; `test/budget.test.ts` enforces it.
- **CPU:** the free plan allows ~10 ms CPU per request. Work out per-page values (London date/time via `Intl`, slugs) once, not per row; `/lessons` renders at most `MAX_ROWS` (300).
- **Data cache:** day data is cached 10 min (1 min if a venue is stale), `src/data.ts`. A `normalise.ts` change can take that long to show, locally and live.
- **Escaping:** the `html` tag escapes interpolated values (`'` → `&#39;`) but not literal template text. Tests must match what's actually emitted.
- **Scripts imported by tests** (e.g. `scripts/links.ts`) guard their run code with `import.meta.main` (Node ≥24.2).
- **Typecheck:** tsc uses Workers types only, so `src/` and `test/` can't import `node:*`; use web APIs (e.g. `CompressionStream`).
- **Scripts can't import `src/`** (extensionless imports), so they keep small copies (e.g. `KNOWN_SPORTS` in `scripts/contract.ts`) with a test that they match. Running a script runs it for real (`node scripts/smoke.ts` hits production); to only load one, `import()` it.
- **Colours:** type and sport colours (`--color-swim/fitness/gym/golf`, `--sport-*`) must stay distinct from the spaces badges (`--color-ok/low/full`). Light-theme values need ≥4.5:1 on white.
- **Lessons:** coaching classes come from Course Pro (`src/coaching.ts`), not the timetable API. Day 0 = Sunday; times are minutes after midnight, local. `spaces: null` = no class size set, so full/not full is unknown. Cached 5 min; a failure is remembered 1 min; a valid empty list is a term break, not an outage. There's no per-class booking link (Book → their login page) and prices aren't public.
- **Teachers:** Course Pro sends teacher names and ids; never store, cache, log or show them (the repo is public too).
- **Term dates** are hard-coded in `TERMS` (`src/lessons.ts`): update them by hand each term.
- **Seasonal:** Christmas decorations render only 1 Dec – 6 Jan, London date (`src/render/xmas.ts`, `public/xmas.css`).
- **Front page:** `/` defaults to the Swim filter but its title and description describe the whole site, because that's what link previews show.
- **Tone:** one low-key "isn't affiliated with Edinburgh Leisure" line (footer, about page) is enough. Don't add "unofficial" to titles or descriptions.
