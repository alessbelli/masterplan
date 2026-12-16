# masterplan

A tiny meal-planner web app on **Cloudflare Workers + D1** (Hono) — a rebuild of
the `MasterPlan3.1.xlsm` workbook. Build a week of meals from a food/recipe
catalog, let the optimizer tune ingredient grams to hit your macro targets, and
roll it up into a shopping list.

**Live PoC:** https://masterplan.aless-jeant.workers.dev — deployed automatically
by **Workers Builds** (the Cloudflare GitHub app) on merge to `main`; see
[`docs/deployment.md`](docs/deployment.md).

> Built with the [`product-builder`](https://github.com/alessbelli/product-builder)
> playbook, kept deliberately light: single package, no market/competitive
> research. Agents read `product-builder/guidance/*` (like a skill) before
> planning or building. **Never commit to `main`** — branch → CI → human review → merge.

## Quick start

```bash
pnpm install
pnpm typecheck
pnpm test            # unit + handler tests against a real local D1 (ms)

pnpm db:setup:local  # migrate + seed the local D1 (368 foods, 356 recipes)
pnpm dev             # wrangler dev — the app at http://127.0.0.1:8787

# e2e (records a Playwright trace). Locally, reuse the sandbox browser:
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm test:e2e
```

## What it does

- `GET /` — the single-page UI (from `public/`).
- `/api/foods`, `/api/recipes` — the catalog: a shared **global** library plus
  per-workspace foods and copy-on-write **variants**; names via locale captions.
- `/api/targets`, `/api/plan`, `/api/days/:d/build`, `/api/days/:d/optimize` —
  set macro targets, plan recipes into the week, expand a day, and run the LP
  **optimizer** (own tiny simplex) to hit macros within tolerance.
- `/api/shopping` — grams per food across the week, grouped by category.
- `GET /health` — liveness; pings D1 and checks every migration is applied.
- `POST /client-error` — the page's uncaught-error beacon.
- Anonymous per-workspace (cookie), no signup.

Every request emits one structured JSON log line with a correlation id.

## Layout

```
src/domain/    Pure TS: macros, simplex LP, day optimizer, shopping, i18n
src/index.ts   Hono API (workspace-scoped)   src/seed.ts  test seeding
public/        Single-page UI
migrations/    D1 schema   db/seed-reference.sql  generated catalog seed
fixtures/      Catalog + golden scenario (also test data)
test/ e2e/     Vitest (real local D1) + one Playwright spec/trace
scripts/      wrangler build step, seed generator, CI trace proof
docs/         spec.md, build-plan.md, roadmap, status, decisions, learnings
```

## Deploy

Workers Builds deploys `main` with stock settings. `wrangler.jsonc`'s
`build.command` (`scripts/wrangler-build.mjs`) applies D1 migrations first, then
bundles the client, so a deploy never ships without either. GitHub Actions only
verifies and holds no Cloudflare token. The D1 `database_id` in `wrangler.jsonc`
is an identifier, not a secret. Details: [`docs/deployment.md`](docs/deployment.md).

## Status

See [`docs/planning/status.md`](docs/planning/status.md) and
[`docs/planning/roadmap.md`](docs/planning/roadmap.md).
