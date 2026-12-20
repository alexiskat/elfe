# CI/CD

All actions are pinned to commit SHAs (Dependabot keeps them current). Jobs run on Node 24.

| Workflow | Trigger | What it does | Secrets |
| --- | --- | --- | --- |
| `ci.yml` | every PR; every push except Markdown- or `docs/`-only ones; manual | `check`: typecheck + tests. `hooks`: gitleaks over the whole history, then the other `.pre-commit-config.yaml` checks (actionlint, YAML/JSON/TOML, whitespace, file size, private keys). `deploy` (main only, after both, one at a time, environment `production`): D1 migrations, `wrangler deploy`, then `scripts/smoke.ts` against the live site | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| `smoke.yml` | every 6 h, manual | `node scripts/smoke.ts` (retried once): elfe.cc serves pages and the Royal Commonwealth Pool week has sessions (never empty, even on 24 Dec), `/lessons` shows the Lessons & coaching page, www → apex 301, the timetable API and the Course Pro coaching API (`all-classes`) still have the fields in `scripts/contract.ts`. Failure opens or refreshes one issue labelled `smoke`; the next green run closes it | none |
| `venues.yml` | Mondays 05:41 UTC, manual | `node scripts/venues.ts`; if `src/venues.json` changed, opens or updates PR `bot/venues-refresh` with the test result in its body | none |
| `eden.yml` | Mondays 05:53 UTC, manual | `node scripts/eden.ts`; if `src/providers/eden.json` (Eden Rock's classes) changed, opens or updates PR `bot/eden-refresh` the same way | none |
| `bus.yml` | 1st of each month 07:41 UTC, manual | `node scripts/bus.ts`: the Lothian Buses, Lothian Country and tram routes within ~450 m of each venue on bustimes.org still match `src/bus.json`. A change opens or refreshes one issue labelled `bus`; the next green run closes it | none |
| `claude-review.yml` | PR opened / updated / ready / reopened | Claude (Sonnet, ≤20 turns) reviews the diff with a repo-specific checklist and keeps one traffic-light comment on the PR (🔴 fix before merge, 🟡 worth a look, 🟢 good to merge), updated on each push. Skips drafts, forks and Dependabot | `CLAUDE_CODE_OAUTH_TOKEN` |
| `claude.yml` | `@claude` in an issue, PR comment or review | Claude Code answers or makes the change on a branch. Both the commenter and the issue/PR author must be `OWNER`, `MEMBER` or `COLLABORATOR`; no shell tools, so it never runs code it reads | `CLAUDE_CODE_OAUTH_TOKEN` |
| `ai-triage.yml` | Mondays 07:07 UTC, manual; does nothing unless a `smoke` issue is open | Snapshots the upstream API and the issue body, then Claude (Sonnet, ≤25 turns, read-only: no edits, shell, network or push) diagnoses the failure and comments a proposed patch on the issue; CI tests it once applied as a PR. To apply it, open a new issue starting `@claude open a PR applying this diff` and paste the diff (the smoke issue is the bot's, so `@claude` replies there are ignored) | `CLAUDE_CODE_OAUTH_TOKEN` |
| `.github/dependabot.yml` | weekly | npm and GitHub Actions updates, minor + patch grouped into one PR each | none |

## Notes

- PRs opened by `GITHUB_TOKEN` (the venues and Eden PRs) don't trigger other workflows. Close and reopen the PR to run `ci` and the Claude review on it.
- The Claude workflows use the job's own `GITHUB_TOKEN`, so comments come from `github-actions[bot]` and no GitHub App is needed. To change the review model, edit `--model` in `claude_args`.
- Run the live check locally: `node scripts/smoke.ts`.
- Other providers' daily data (Climbing Hangar sessions, Alien Rock events, ski courses: `src/providers/`) is filled by the Worker's own crons, 05:00 and 05:30 UTC, not by a workflow. Right after the first deploy with the `daily` table it's empty until that run, so the Hangar shows "may be out of date" and /lessons has no ski courses. To fill it sooner: Cloudflare dashboard → Workers → elfe → Settings → Trigger events → each cron's "Trigger" button, or wait.
