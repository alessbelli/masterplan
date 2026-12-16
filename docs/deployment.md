# Deployment

masterplan runs on **Cloudflare Workers + D1**, deployed automatically by
**Workers Builds** (the Cloudflare GitHub app) with its **stock settings**.
Everything the deploy does is described in this repo, not in the dashboard.

**Live:** <https://masterplan.aless-jeant.workers.dev>

## How deploys happen

```
push to a branch ──▶ npx wrangler versions upload   (a preview version)
                     └─ build.command: migrate the preview DB if configured (warning only), bundle client
merge to main ────▶ npx wrangler deploy
                     └─ build.command: scripts/wrangler-build.mjs
                          1. migrate  wrangler d1 migrations apply masterplan --remote
                                      (Workers Builds on main only; failure = nothing deploys)
                          2. client   esbuild → public/planner-core.js
                     └─ upload Worker + assets
```

- `wrangler.jsonc`'s `build.command` runs before every `wrangler deploy`,
  `wrangler versions upload` and `wrangler dev`. Workers Builds runs
  `npx wrangler deploy` directly, so anything only in an npm script (like the
  old `pnpm build:client`) is silently skipped. That's how sibling projects
  shipped a blank UI (scalable-fractal-graphics #2) and skipped migrations
  (test-miter #2).
- **Migrations run before the new code is uploaded.** Every migration must
  work with the code that's currently live (expand, deploy, contract). Add the
  file to `migrations/` *and* its name to `src/migrations.ts`: `/health`
  returns 503 `migrations_pending` until the database has all of them.
- **Workers Builds token:** the migrate step needs **D1: Edit** on the build's
  API token. If a `main` build fails at `migrate` with an auth error, add it
  under Worker → Settings → Build → API token.
- GitHub Actions only verifies. It holds no Cloudflare credentials.

### What actually protects production

Workers Builds deploys on push to `main`; it does **not** wait for the Actions
run. That's acceptable only because nothing reaches `main` except through a
reviewed PR. Enforce it with **branch protection** on `main`: require the
`verify` check, require a pull request + review, disallow direct pushes.

## One-time setup (Cloudflare dashboard)

Workers → `masterplan` → **Settings → Build**: connect `alessbelli/masterplan`,
production branch `main`, and leave the rest at the defaults (root `/`, deploy
`npx wrangler deploy`, non-production `npx wrangler versions upload`). The
build command only needs to install dependencies (`pnpm install
--frozen-lockfile`) so esbuild and wrangler are there.

## Previews with their own database (optional, recommended)

Branch versions currently share production's D1. Newer projects (tabaq,
photobook) give previews their own database and bucket. To do the same:

1. `npx wrangler d1 create masterplan-preview` (needs a human: it creates a resource).
2. Add `wrangler.preview-migrations.jsonc`:
   ```jsonc
   { "d1_databases": [{ "binding": "PREVIEW_DB", "database_name": "masterplan-preview",
       "database_id": "<id>", "migrations_dir": "migrations" }] }
   ```
   The build script then migrates it on every branch build
   (`pnpm db:migrate:preview` by hand).
3. Add a `previews` block to `wrangler.jsonc` pointing `DB` at
   `masterplan-preview`. If Workers Builds is switched to `npx wrangler preview`,
   wrangler refuses to build without this block (photobook #27).
4. From then on, every new binding or var goes **both** top level and under
   `previews`. Secrets don't carry over.

## Manual deploy (escape hatch)

```bash
CI=1 npx wrangler d1 migrations apply masterplan --remote   # if migrations changed
npx wrangler deploy --dry-run                               # validate (builds the client)
npx wrangler deploy                                         # confirm with a human first
```

Remote D1 migrations, seeds and deploys are production operations: confirm with
a human first (`product-builder/guidance/09`). A token in the environment is not
permission.

## Observability

- One JSON log line per request with a request id, timing and the deployed
  version (`version_metadata` binding). `Server-Timing` on every response.
- The page reports uncaught errors to `POST /client-error` (logged as
  `client.error`).
- `/health` checks D1 and the migration list.
- Reading logs: `npx wrangler tail masterplan` where websockets are allowed.
  From a sandbox that blocks them (or blocks the npm registry), use the
  dashboard's Logs tab or the APIs with curl and a read-only token: the Workers
  observability query API (`/accounts/<id>/workers/observability/telemetry/query`)
  or the GraphQL Analytics API (`workersInvocationsAdaptive`). See
  `docs/learnings.md`.

## Checklist status

- [x] `wrangler.jsonc` with `$schema` + `observability.enabled` + `build.command`
- [x] Migrations applied at deploy; `/health` checks them
- [x] CI contains no deploy step and no Cloudflare token
- [ ] Workers Builds token has **D1: Edit**
- [ ] **Branch protection on `main`** requiring `verify` + review
- [ ] R2 trace secrets (`R2_TRACES_*`) set as repo secrets
- [ ] Preview database (optional, above)
- [ ] Custom domain `masterplan.moutarde.ai`, attached through the API so the
      build token needs no DNS permission
