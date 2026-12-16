# Learnings from sibling projects

masterplan (July 2026) became the template later projects copied: landing,
scalable-fractal-graphics and others say so. They then solved the same problems
in better ways. This file collects what they found, so a new project starting
from masterplan starts from where they ended up. Survey date: 2026-12-16.

Generic playbook items belong in `product-builder/guidance`; this file is the
evidence trail and the masterplan-specific view.

## Adopted in masterplan

| Lesson | Came from | Here |
|---|---|---|
| Put build steps in `wrangler.jsonc` `build.command`; Workers Builds skips npm scripts | sfg #2 (blank UI), test-miter #2 (no migrations) | `scripts/wrangler-build.mjs` |
| Migrate D1 at deploy, before the code; expand/deploy/contract; `/health` 503 until applied | tabaq, photobook, test-miter | `src/migrations.ts`, `/health` |
| Traces to one private R2 bucket, failures + named proof only, 3-day links, proof check | tabaq #5, #51 (Actions storage full at 1.8 GB) | `scripts/*traces*`, `check-proof.mjs`, PR template |
| `checkpoint()` steps with real screenshots | tabaq | `e2e/checkpoint.ts` |
| Client-error beacon, deployed version in logs | ny-subway, sfg | `/client-error`, `version_metadata` |
| A "known gotchas" list agents append to | bike-to-strava, tabaq, sound-locator | `CLAUDE.md` |

## Not adopted yet

- **Previews with their own D1 / R2** (`previews` block + preview migrations
  config). Steps in `docs/deployment.md`; needs a database created by a human.
- **Custom domain** `<app>.moutarde.ai`, attached through the API (tabaq), and
  a card in the landing gallery.

## Hard problems and what fixed them

| Problem | Where | Resolution |
|---|---|---|
| Legacy encrypted `.prj` saves | photobook #1–#16 | SQLite SEE (AES-128-OFB), not wxSQLite3; key recovered under headless Wine; decrypt moved into the Worker so the key never leaves Cloudflare. |
| R2 multipart fails above 8 MiB | photobook #23 | Non-final parts must be equal size; split into exact 8 MiB parts. |
| Blank icons in an Expo web build | tabaq #4 | Expo writes pnpm-style asset paths; the assets server 307s to the encoded path and Chrome loops. Follow that redirect in the Worker. |
| Players lost after a deploy | fib-game #15 | Durable Object state was memory-only. Persist to `ctx.storage`, restore in `blockConcurrencyWhile`, re-arm alarms, version the shape. |
| Push reminders silently stopped | back-workout #2 | Dead subscription (404/410). Tombstone it, answer 410 on re-register, app re-subscribes. |
| Contact form 502 | landing #3 | `send_email` object API needs Email Sending onboarding; with Email Routing only, send an `EmailMessage` to the verified address. Resend first, Cloudflare fallback (tabaq). |
| D1 errors as generic 500s | rachnote #38 | D1 HTTP API returns 400 with `success:false`; read the body. |
| CI fails with all tests passing | photo-scanner #6 | Long sync tests starve Vitest's 60 s RPC; yield with `setImmediate`. |
| Flaky tests | photobook #41, #42 | Tests waited out real pacing; UI showed "Saved" too early. Inject timers; make saved state truthful. |
| `ERR_CONNECTION_REFUSED` in e2e | bike-to-strava | `localhost` → `::1`, wrangler binds IPv4. Use `127.0.0.1`. |
| Phones stuck on old code | sound-locator, tabaq | Native change → new Expo fingerprint → OTA stops reaching old APKs. Rebuild. EAS internal APK links also expire after 14 days. |
| Model calls capped or unreachable | tabaq | Workers AI free allocation stops (4006); OpenRouter blocked from the sandbox, so evaluate through a Preview that holds the key. Label stub output. |
| UI felt slow | masterplan ADR-0003 | Round-trips, not work. Load once, compute on the client with the same tested code. |
| No CLI in the sandbox | rachnote #59 | npm/PyPI blocked; Cloudflare GraphQL Analytics + D1 REST via curl cover logs. Modal needs `modal[api-proxy-support]` behind the proxy. |

## Toolkit seen across projects

- Cloudflare bindings: Workflows (long exports), Browser Rendering, Images,
  Workers AI, `send_email`, Durable Objects (realtime), `version_metadata`,
  `global_fetch_strictly_public` when fetching user-supplied URLs.
- Agent access: an MCP server inside the app's Worker with OAuth 2.1 delegated
  scopes, id-based edits, conflict checks and undo (photobook ADR-0005), plus
  consented debug access and feedback tools (ADR-0012).
- Outside Cloudflare: Resend (email), Modal (GPU, models cached per warm
  container), EAS internal APKs + an OTA `update-preview.sh`, Git LFS or an R2
  corpus for ML test data.
- Process: `DEBUGGING.md` with a knowledge log (rachnote); i18n from day one
  with key-parity tests (tabaq); offline outbox with replayable writes (tabaq,
  photobook); before/after benchmarks with error bars on algorithm changes
  (sound-locator).
