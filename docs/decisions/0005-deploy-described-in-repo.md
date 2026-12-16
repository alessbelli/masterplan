# 0005 — The deploy is described in the repo: build step migrates and bundles

- **Status:** accepted
- **Date:** 2026-12-16
- **Supersedes:** the manual-migration and dashboard build-command parts of `docs/deployment.md`

## Context

Workers Builds deploys with `npx wrangler deploy`. Steps that live only in npm
scripts or the dashboard's build command are easy to lose: a sibling project
shipped a blank UI because its client bundle step wasn't run
(scalable-fractal-graphics #2), another never applied its migrations
(test-miter #2). masterplan relied on both a dashboard build command and manual
`db:migrate:remote`.

## Decision

- `wrangler.jsonc` `build.command` runs `scripts/wrangler-build.mjs` before every
  deploy, versions upload and dev. In Workers Builds on `main` it applies D1
  migrations to production first; a failure stops the deploy. On other
  branches it migrates a preview database if one is configured. It then
  bundles the client.
- Migrations must work with the code that's live (expand, deploy, contract).
- `src/migrations.ts` lists the migrations the code needs; `/health` returns 503
  until all are applied.
- Workers Builds stays on stock settings; GitHub Actions only verifies.

## Consequences

- A deploy can't ship without its bundle or its schema.
- The Workers Builds token needs D1: Edit.
- Seeding the shared catalog stays a deliberate, human-confirmed step.
