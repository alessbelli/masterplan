#!/usr/bin/env node
/**
 * Share a Playwright run's traces as one-click links: upload each trace.zip to
 * the private, shared `e2e-traces` R2 bucket, then link it into
 * https://trace.playwright.dev through a presigned GET (scripts/r2-presign.mjs).
 * With TRACES_SCOPE=failed (CI) only failing tests are uploaded, plus passing
 * tests a PR's trace-proof block names; everything else is dropped.
 * The bucket, key layout and links.json shape are a contract shared by every
 * project: product-builder/guidance/04 ("Pattern D").
 *
 * The links are bearer links: anyone holding one can open that trace for 3
 * days, then the URL stops working and the bucket's lifecycle rule deletes the
 * object. The bucket's CORS rule lets only trace.playwright.dev read it from a
 * browser. Traces come from e2e runs against seeded test data, never real users.
 *
 * Usage:
 *   node scripts/share-traces.mjs [--report e2e/traces/results.json]
 *
 * Env:
 *   R2_TRACES_ACCESS_KEY_ID, R2_TRACES_SECRET_ACCESS_KEY  an R2 API token with
 *     Object Read & Write on the traces bucket only. Unset: skips and exits 0.
 *   R2_TRACES_S3_API    the bucket's "S3 API" URL from the R2 dashboard, with
 *     or without the bucket: https://<account id>.r2.cloudflarestorage.com[/e2e-traces]
 *   R2_TRACES_BUCKET    when the URL names no bucket; default e2e-traces
 *   TRACES_PREFIX       object key prefix; default <owner>/<repo>/<run id>-<attempt>
 *     in Actions, local/<timestamp> otherwise
 *   TRACES_SCOPE       `failed`: upload failures and trace-proof matches only;
 *     default: every trace
 *   GITHUB_STEP_SUMMARY (Actions) the link table is appended to the job summary
 *   GITHUB_TOKEN + GITHUB_REPOSITORY + PR_NUMBER  also keep one PR comment
 *     (found by its marker) updated with the latest run's links, and fill
 *     the PR description's proof block (below)
 *
 * Proof in the PR description: a block naming the spec a reviewer should
 * watch is filled with that spec's trace link on every run, so it always
 * shows the latest head (product-builder guidance/04, "Human proof"):
 *
 *   <!-- trace-proof: gallery lists, re-edits -->
 *   _CI fills this in._
 *   <!-- /trace-proof -->
 *
 * The text after `trace-proof:` is matched, case-insensitively, against each
 * test's "file › title" and its output dir name.
 *
 * Writes e2e/traces/links.json next to the report, for agents and scripts.
 * Locally, behind a proxy, run with NODE_USE_ENV_PROXY=1.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { presign } from "./r2-presign.mjs";

/** Links (and the bucket objects' useful life) last 3 days. */
export const LINK_TTL = 3 * 24 * 60 * 60;

export const VIEWER = "https://trace.playwright.dev/";
export const MARKER = "<!-- playwright-traces -->";
const ICON = { passed: "✅", failed: "❌", timedOut: "❌", interrupted: "⚠️", skipped: "⏭️" };

/**
 * Every test result that recorded a trace, from Playwright's JSON report,
 * failures first. Each gets a key-safe `slug` (Playwright's own output dir name).
 */
export function collectTraces(report) {
  const out = [];
  const walk = (suite, titles) => {
    const here = suite.title && suite.title !== suite.file ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        for (const r of t.results ?? []) {
          const trace = r.attachments?.find((a) => a.name === "trace" && a.path);
          if (!trace) continue;
          out.push({
            project: t.projectName,
            file: spec.file,
            title: [...here, spec.title].join(" › "),
            status: r.status,
            retry: r.retry,
            error: r.errors?.[0]?.message?.split("\n")[0]?.replace(/\u001b\[[0-9;]*m/g, "") ?? null,
            path: trace.path,
            slug: basename(dirname(trace.path)),
          });
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const s of report.suites ?? []) walk(s, []);
  const failing = (x) => (x.status === "passed" || x.status === "skipped" ? 1 : 0);
  return out.sort((a, b) => failing(a) - failing(b));
}

/** The `trace-proof:` needles in a PR description. */
export function proofNeedles(body) {
  return [...(body ?? "").matchAll(/<!-- trace-proof:\s*(.+?)\s*-->/g)].map((m) => m[1].toLowerCase());
}

const isPass = (t) => t.status === "passed" || t.status === "skipped";
const matches = (t, needle) => `${t.file} › ${t.title}`.toLowerCase().includes(needle) || t.slug.toLowerCase().includes(needle);

/** What to upload under TRACES_SCOPE=failed: every failure, and the passes a proof block names. */
export function selectTraces(traces, needles) {
  return traces.filter((t) => !isPass(t) || needles.some((n) => matches(t, n)));
}

/** Base URL for object keys, from the dashboard's S3 API URL (bucket optional). */
export function bucketUrl(s3Api, bucket = "e2e-traces") {
  const u = new URL(s3Api);
  const named = u.pathname.split("/").filter(Boolean)[0];
  return `${u.origin}/${named ?? bucket}`;
}

export const viewerUrl = (zipUrl) => `${VIEWER}?trace=${encodeURIComponent(zipUrl)}`;

/** Markdown for the job summary and the PR comment. */
export function renderMarkdown(traces, { runUrl, sha, expiresAt }) {
  const failed = traces.filter((t) => t.status !== "passed" && t.status !== "skipped");
  const passed = traces.filter((t) => t.status === "passed");
  const counts = [failed.length && `❌ ${failed.length} failed`, passed.length && `✅ ${passed.length} passed`].filter(Boolean).join(", ");
  const row = (t) => {
    const retry = t.retry ? ` (retry ${t.retry})` : "";
    const err = t.error ? `<br><sub>${escapeCell(t.error.slice(0, 160))}</sub>` : "";
    return `| ${ICON[t.status] ?? t.status} | ${projectTag(t)}${escapeCell(t.title)}${retry}${err} | [view](${t.viewer}) · [zip](${t.url}) |`;
  };
  const table = (rows) => ["| | test | trace |", "|---|---|---|", ...rows.map(row)].join("\n");
  const meta = [runUrl && `[run](${runUrl})`, sha && `\`${sha.slice(0, 7)}\``, `links expire ${expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC`]
    .filter(Boolean)
    .join(" · ");
  return [
    MARKER,
    `### Playwright traces: ${counts || "none recorded"}`,
    meta,
    "",
    failed.length ? table(failed) : "",
    passed.length ? `<details${failed.length ? "" : " open"}><summary>Passed (${passed.length})</summary>\n\n${table(passed)}\n\n</details>` : "",
    "",
    failed.length || passed.length ? "" : "<sub>Only failing tests and the PR's proof spec keep a trace.</sub>",
    "<sub>Agents: `node scripts/trace-digest.mjs '<zip link>'` prints the steps, errors and failed requests.</sub>",
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
}

const PROOF = /(<!-- trace-proof:\s*(.+?)\s*-->)[\s\S]*?(<!-- \/trace-proof -->)/g;

/** The PR body with each proof block filled from this run's traces. */
export function fillProof(body, traces, { runUrl, sha, expiresAt }) {
  return body.replace(PROOF, (_, open, needle, close) => {
    const n = needle.toLowerCase();
    const hits = traces.filter((t) => `${t.file} › ${t.title}`.toLowerCase().includes(n) || t.slug.toLowerCase().includes(n));
    const meta = [runUrl && `[run](${runUrl})`, sha && `\`${sha.slice(0, 7)}\``, `link expires ${expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC`]
      .filter(Boolean)
      .join(" · ");
    const lines = hits.length
      ? hits.slice(0, 3).map((t) => `**[▶ Open the trace: ${t.title}](${t.viewer})**  \n<sub>${ICON[t.status] ?? t.status} ${t.status} · ${projectTag(t)}${t.file} · ${meta}</sub>`)
      : [`⚠️ No trace in this run matches \`${needle}\`. <sub>${meta}</sub>`];
    return `${open}\n${lines.join("\n\n")}\n${close}`;
  });
}

const LINKS = /(<!-- trace-links -->)[\s\S]*?(<!-- \/trace-links -->)/g;

/** The PR body with its trace-links block listing every trace this run kept. */
export function fillLinks(body, traces, { runUrl, sha, expiresAt }) {
  return body.replace(LINKS, (_, open, close) => {
    const meta = [runUrl && `[run](${runUrl})`, sha && `\`${sha.slice(0, 7)}\``, `links expire ${expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC`]
      .filter(Boolean)
      .join(" · ");
    const rows = traces.map((t) => `- ${ICON[t.status] ?? t.status} [${t.title}](${t.viewer}) <sub>${projectTag(t)}${t.file}</sub>`);
    return `${open}\n${rows.length ? rows.join("\n") : "_No failing tests; nothing to debug._"}\n<sub>${meta}</sub>\n${close}`;
  });
}

async function readPrBody({ token, repo, pr }) {
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls/${pr}`, { headers: ghHeaders(token) });
  if (!res.ok) throw new Error(`read PR: ${res.status} ${await res.text()}`);
  return (await res.json()).body ?? "";
}

const ghHeaders = (token) => ({ authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "share-traces" });

async function fillPrBody(traces, meta, { token, repo, pr }) {
  const api = `https://api.github.com/repos/${repo}/pulls/${pr}`;
  const headers = ghHeaders(token);
  const body = await readPrBody({ token, repo, pr });
  const next = fillLinks(fillProof(body, traces, meta), traces, meta);
  if (next === body) return false;
  const patch = await fetch(api, { method: "PATCH", headers, body: JSON.stringify({ body: next }) });
  if (!patch.ok) throw new Error(`update PR body: ${patch.status} ${await patch.text()}`);
  return true;
}

/** "`app` " for a named Playwright project, nothing for the unnamed default. */
const projectTag = (t) => (t.project ? `\`${t.project}\` ` : "");

const escapeCell = (s) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;");

async function upsertPrComment(body, { token, repo, pr }) {
  const api = `https://api.github.com/repos/${repo}/issues/${pr}/comments`;
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "share-traces" };
  const list = await fetch(`${api}?per_page=100`, { headers });
  if (!list.ok) throw new Error(`list comments: ${list.status} ${await list.text()}`);
  const mine = (await list.json()).find((c) => c.body?.startsWith(MARKER) && c.user?.type === "Bot");
  const res = mine
    ? await fetch(mine.url, { method: "PATCH", headers, body: JSON.stringify({ body }) })
    : await fetch(api, { method: "POST", headers, body: JSON.stringify({ body }) });
  if (!res.ok) throw new Error(`${mine ? "update" : "create"} comment: ${res.status} ${await res.text()}`);
  return (await res.json()).html_url;
}

async function main() {
  const env = process.env;
  const at = process.argv.indexOf("--report");
  const reportPath = at > 0 ? process.argv[at + 1] : "e2e/traces/results.json";

  if (!env.R2_TRACES_ACCESS_KEY_ID || !env.R2_TRACES_SECRET_ACCESS_KEY || !env.R2_TRACES_S3_API) {
    console.log("R2_TRACES_* not set; not sharing traces. Run the e2e locally to get traces.");
    return;
  }
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    console.log(`No Playwright report at ${reportPath}; the e2e step didn't run.`);
    return;
  }

  let traces = collectTraces(report);
  const canPr = env.GITHUB_TOKEN && env.PR_NUMBER && env.GITHUB_REPOSITORY;
  if (env.TRACES_SCOPE === "failed") {
    const needles = canPr ? proofNeedles(await readPrBody({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPOSITORY, pr: env.PR_NUMBER })) : [];
    traces = selectTraces(traces, needles);
  }
  const base = bucketUrl(env.R2_TRACES_S3_API, env.R2_TRACES_BUCKET || undefined);
  const prefix =
    env.TRACES_PREFIX ||
    (env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${env.GITHUB_REPOSITORY}/${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT ?? 1}`
      : `local/${new Date().toISOString().replace(/[:.]/g, "-")}`);
  const creds = { accessKeyId: env.R2_TRACES_ACCESS_KEY_ID, secretAccessKey: env.R2_TRACES_SECRET_ACCESS_KEY };
  const now = new Date();

  await Promise.all(
    traces.map(async (t, i) => {
      const objectUrl = `${base}/${prefix}/${String(i).padStart(2, "0")}-${t.slug}.zip`;
      const put = await fetch(presign({ ...creds, method: "PUT", url: objectUrl, expires: 600, now }), {
        method: "PUT",
        body: readFileSync(t.path),
        headers: { "content-type": "application/zip" },
      });
      if (!put.ok) throw new Error(`upload ${t.slug}: ${put.status} ${await put.text()}`);
      t.url = presign({ ...creds, method: "GET", url: objectUrl, expires: LINK_TTL, now });
      t.viewer = viewerUrl(t.url);
    }),
  );

  const expiresAt = new Date(now.getTime() + LINK_TTL * 1000);
  const runUrl = env.GITHUB_RUN_ID && `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  const sha = env.PR_HEAD_SHA || env.GITHUB_SHA;
  const markdown = renderMarkdown(traces, { runUrl, sha, expiresAt });

  const linksPath = join(dirname(reportPath), "links.json");
  writeFileSync(
    linksPath,
    JSON.stringify({ expiresAt, runUrl, sha, traces: traces.map(({ path, ...t }) => t) }, null, 2),
  );
  console.log(markdown);
  console.log(`\nWrote ${linksPath}`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  if (canPr) {
    const pr = { token: env.GITHUB_TOKEN, repo: env.GITHUB_REPOSITORY, pr: env.PR_NUMBER };
    console.log(`PR comment: ${await upsertPrComment(markdown, pr)}`);
    if (await fillPrBody(traces, { runUrl, sha, expiresAt }, pr)) console.log("Filled the proof and trace-links blocks in the PR description.");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
