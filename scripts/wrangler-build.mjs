#!/usr/bin/env node
/**
 * wrangler.jsonc `build.command`: wrangler runs this before every
 * `wrangler deploy`, `wrangler versions upload` and `wrangler dev`, locally and
 * in Workers Builds. Keeping it here (not in the dashboard) means a deploy can
 * never ship without its client bundle or its migrations.
 *
 *  1. migrate  Workers Builds only (WORKERS_CI=1).
 *              On `main`: apply D1 migrations to production (`masterplan`)
 *              before the new code is uploaded. A failure stops the build, so
 *              code never meets an older schema.
 *              On other branches: if `wrangler.preview-migrations.jsonc`
 *              exists, apply them to the preview database. A failure there is
 *              only a warning (the Preview's /health says so).
 *              Locally, migrate by hand (`pnpm db:migrate:local`).
 *              Every migration must also work with the code that's live
 *              (expand, deploy, contract).
 *  2. client   esbuild bundle of the shared domain code → public/planner-core.js.
 *
 * Why: Workers Builds runs `npx wrangler deploy`, not `pnpm deploy`, so steps in
 * npm scripts are silently skipped (test-miter #2, scalable-fractal-graphics #2).
 * The Workers Builds API token needs **D1: Edit** for step 1.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE = "masterplan";
const PREVIEW_CONFIG = "wrangler.preview-migrations.jsonc";

function exec(cmd, args) {
  const started = Date.now();
  const result = spawnSync(cmd, args, { stdio: "inherit", cwd: root });
  return { ok: result.status === 0, status: result.status, ms: Date.now() - started };
}

function run(step, cmd, args) {
  const r = exec(cmd, args);
  console.log(JSON.stringify({ event: "build", step, ok: r.ok, ms: r.ms }));
  if (!r.ok) {
    console.error(`\nbuild stopped at "${step}". Nothing after it ran.\n`);
    process.exit(r.status ?? 1);
  }
}

const ci = process.env.WORKERS_CI === "1";
const branch = process.env.WORKERS_CI_BRANCH ?? null;
console.log(JSON.stringify({ event: "build", step: "start", ci, branch }));

if (ci && branch === "main") {
  run("migrate", "npx", ["wrangler", "d1", "migrations", "apply", DATABASE, "--remote"]);
} else if (ci && existsSync(resolve(root, PREVIEW_CONFIG))) {
  const r = exec("npx", ["wrangler", "d1", "migrations", "apply", "PREVIEW_DB", "--remote", "--config", PREVIEW_CONFIG]);
  console.log(JSON.stringify({ event: "build", step: "migrate_preview", ok: r.ok, ms: r.ms }));
}

run("client", "npx", [
  "esbuild", "src/client/planner-core.ts", "--bundle", "--format=esm", "--target=es2020", "--minify",
  "--outfile=public/planner-core.js",
]);
