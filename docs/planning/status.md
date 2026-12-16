# masterplan — status snapshot

> Human-readable snapshot only. **GitHub Issues are the source of truth** for
> task status (`product-builder/guidance/07`).

_Last updated: 2026-07-26_

## Now
- **PoC is built and deployed:** https://masterplan.aless-jeant.workers.dev
  (Cloudflare Workers + D1). The core loop works end to end — food/recipe
  catalog (368 foods, 356 recipes seeded), manual macro targets, week planning,
  day build, the LP **optimizer** (own TS simplex), and shopping-list rollup.
- 22 tests (domain + handler vs real D1) + one Playwright e2e trace; all green.
- Spec/plan: `spec.md`, `build-plan.md` (decisions resolved in §9).

## Next
1. Post-PoC per `build-plan.md`: the **macro calculator** (feature 9),
   **progression** log + CSV import (feature 10), recipe create/edit UI, food
   category management, and filling in translations.
2. Optional hardening: auth/durable users, global-catalog moderation, Imperial
   units, charts.

## Blocked / needs a human
- **Workers Builds token needs D1: Edit** so `main` builds can apply
  migrations (`docs/deployment.md`).
- **Branch protection on `main`** (require `verify` + review).
- **R2 trace secrets** (`R2_TRACES_ACCESS_KEY_ID`, `R2_TRACES_SECRET_ACCESS_KEY`,
  `R2_TRACES_S3_API`) as repo secrets, for hosted trace links. Until then CI
  keeps failing traces as a 3-day artifact.

## Provisioning / deploy (done; recorded for reproducibility)
```bash
wrangler d1 create masterplan            # → database_id (now in wrangler.jsonc)
pnpm gen:seed                            # fixtures → db/seed-reference.sql
wrangler d1 migrations apply masterplan --remote
pnpm db:seed:remote                      # one-time load of the shared catalog
wrangler deploy
```

## Recently done
- Built + deployed the meal-planner PoC (domain, API, UI, tests). Live at
  https://masterplan.aless-jeant.workers.dev
- Repo scaffolded from the product-builder playbook (kept light: single package,
  no market/technical research). See `docs/decisions/`.
