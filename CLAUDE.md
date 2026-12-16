# masterplan — agent context

masterplan is a tiny web app on Cloudflare Workers + D1. This file orients an
agent working in this repo.

## Pull the playbook first

You start with two repos in context: **this repo** and **product-builder**. Treat
`product-builder` like a skill — read its `guidance/*` before planning or
building. Start at `product-builder/CLAUDE.md`. Prime directives:

- **Never commit to `main`.** Branch → draft PR → CI green → human review → merge.
- **Check the environment/credentials first**; ask for what's missing (`guidance/09`).
- **Iteration loops < 1s** wherever possible; ≤ 30–60s for complex flows.
- **Prove web progress with one Playwright trace** of an e2e behavioral spec.
- **Observability-first**, like test-first (`guidance/10`).
- **Be frugal** with CI minutes/tokens; run tests locally before pushing.

## Intentionally lighter than the full playbook

This project's scope is known, so we skip the heavy discovery: **no
`docs/research/` (market or technical), no competitive analysis**. We also keep a
**single package** (no pnpm workspace / `apps` + `services` + `packages` split)
because the app is tiny. Both deviations are recorded in `docs/decisions/`.

## Where things are

- `src/index.ts` — the Hono Worker (routes, D1 access, request logging,
  `/health`, `/client-error`).
- `src/domain/` — pure domain logic (macros, simplex, optimizer, shopping,
  i18n), unit-tested in milliseconds and bundled to the browser
  (`src/client/planner-core.ts` → `public/planner-core.js`, ADR-0003).
- `src/log.ts` — structured JSON logging. `src/migrations.ts` — the migration
  list `/health` checks.
- `migrations/` — D1 schema. `public/` — static UI.
- `scripts/wrangler-build.mjs` — wrangler's build step: migrates D1 on `main`
  in Workers Builds, bundles the client. `scripts/*traces*`, `check-proof`,
  `r2-presign` — CI trace proof.
- `test/` — Vitest against a real local D1 (`@cloudflare/vitest-pool-workers`).
- `e2e/` — one Playwright spec + traces; `e2e/checkpoint.ts` for proof steps.
- `docs/planning/` — roadmap, status. `docs/decisions/` — ADRs.

## The loops

```
pnpm install
pnpm test        # unit + handler tests (ms) — the inner loop
pnpm typecheck
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm test:e2e  # web e2e + trace
```

- **Prove UI work with a trace.** A PR that adds or changes an e2e spec names
  it in the PR template's `<!-- trace-proof: … -->` block; CI fills in its
  trace link and the "Proof check" step fails without one. Walk the journey in
  `checkpoint(page, "<what you should see>", …)` steps, each attaching a real
  screenshot. Before asking for review, look at them:
  `node scripts/trace-digest.mjs '<link>'` (`NODE_USE_ENV_PROXY=1` in a sandbox).

## Working here

- Claim a `status:ready`, unassigned GitHub Issue (assign self →
  `status:in-progress`). One issue = one branch = one draft PR (`guidance/07`).
- Keep tasks self-contained; prefer adding files over editing shared ones.
- Record reusable learnings back in `product-builder/learnings/` (`guidance/11`);
  `docs/learnings.md` collects what sibling projects found.
- **Migrations:** add the file to `migrations/` *and* its name to
  `src/migrations.ts`. Never edit an applied one. It must work with the live
  code (expand, deploy, contract): it runs before the new code ships.

## Deployed

- Live at https://masterplan.aless-jeant.workers.dev. D1 is provisioned
  (`wrangler.jsonc` has the real `database_id`) and seeded from
  `db/seed-reference.sql`. Workers Builds deploys `main` with stock settings;
  `wrangler.jsonc`'s `build.command` migrates and bundles. No Cloudflare token
  in GitHub Actions. See `docs/deployment.md`.
- Confirm production deploys, remote migrations and seeds with a human first.

## Known gotchas (append here when you hit a new one)

- Workers Builds runs `npx wrangler deploy`, not `pnpm deploy`: put build steps
  in `wrangler.jsonc`'s `build.command`, never only in npm scripts.
- e2e URLs use `127.0.0.1`, not `localhost`: on some runners `localhost` is
  `::1` while `wrangler dev` binds IPv4.
- The client bundle is a build artifact (git-ignored). `wrangler dev` builds it;
  `pnpm build:client` does it alone.
- Long synchronous tests can trip Vitest's 60 s worker RPC timeout while all
  tests pass; yield with `setImmediate` between tests (photo-scanner #6).
- Don't make tests wait out real timers or pacing; inject them (photobook #42).
- `wrangler tail` needs websockets, often blocked in sandboxes; read logs via
  the observability or GraphQL API instead (`docs/deployment.md`).
- D1's HTTP API reports SQL errors as HTTP 400 with `success:false` in the
  body; read the body, not the status (rachnote #38).
- R2 multipart uploads need every part but the last to be the same size
  (photobook #23).

## Post-PoC (planned)

- Macro calculator, progression log + CSV import, recipe create/edit UI, food
  category management, translations. See `docs/planning/build-plan.md`.
