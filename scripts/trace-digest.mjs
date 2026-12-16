#!/usr/bin/env node
/**
 * Read a Playwright trace without a browser: the test's steps with timings and
 * errors, console errors, failed requests, and the screenshot and page snapshot
 * nearest the failure. For agents iterating on a red e2e run; humans open the
 * same zip in https://trace.playwright.dev.
 *
 * Usage:
 *   node scripts/trace-digest.mjs <trace.zip | extracted dir | https URL>
 *   node scripts/trace-digest.mjs '<presigned zip link from the PR comment>'
 *
 * A URL is downloaded and every zip is extracted (with `unzip`) into a temp
 * dir, which is printed so the screenshots under resources/ can be opened.
 * Behind a proxy, run with NODE_USE_ENV_PROXY=1.
 *
 * The format: test.trace holds the runner's steps (before/after pairs, nested
 * by parentId); N-trace.trace holds the browser side (console, screencast
 * frames, DOM snapshots); N-trace.network is HAR entries. All share one clock.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*m/g, "");
const readLines = (file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const ms = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}ms`);

/** Runner steps as a tree, hooks and fixtures dropped unless they failed. */
export function steps(events) {
  const byId = new Map();
  for (const e of events) {
    if (e.type === "before") byId.set(e.callId, { ...e, children: [] });
    if (e.type === "after" && byId.has(e.callId)) Object.assign(byId.get(e.callId), { endTime: e.endTime, error: e.error, attachments: e.attachments });
  }
  const noise = new Set(["hook", "fixture", "test.attach"]);
  const roots = [];
  for (const s of byId.values()) {
    const parent = s.parentId && byId.get(s.parentId);
    (parent ? parent.children : roots).push(s);
  }
  const prune = (list) =>
    list.flatMap((s) => {
      s.children = prune(s.children);
      if (!noise.has(s.method)) return [s];
      return s.error ? [s] : s.children.filter((c) => c.error);
    });
  return { tree: prune(roots), all: [...byId.values()] };
}

export function digest(dir) {
  const files = readdirSync(dir);
  const runner = existsSync(join(dir, "test.trace")) ? readLines(join(dir, "test.trace")) : [];
  const browser = files.filter((f) => /^\d+-trace\.trace$/.test(f)).flatMap((f) => readLines(join(dir, f)));
  const network = files.filter((f) => /^\d+-trace\.network$/.test(f)).flatMap((f) => readLines(join(dir, f)));
  const { tree, all } = steps(runner);
  const t0 = Math.min(...all.map((s) => s.startTime), ...browser.filter((e) => e.startTime).map((e) => e.startTime));
  const at = (t) => `+${ms(t - t0)}`;
  const out = [];

  const meta = runner.find((e) => e.type === "context-options");
  if (meta) out.push(`Playwright ${meta.playwrightVersion}, ${meta.platform}`);

  out.push("", "## Steps");
  const walk = (list, depth) => {
    for (const s of list) {
      const where = s.stack?.[0] ? `  ${s.stack[0].file.split("/").slice(-2).join("/")}:${s.stack[0].line}` : "";
      const took = s.endTime ? ms(s.endTime - s.startTime) : "never finished";
      out.push(`${"  ".repeat(depth)}${s.error ? "✗" : "·"} ${at(s.startTime)} ${s.title} (${took})${where}`);
      if (s.error && !s.children.some((c) => c.error)) {
        for (const line of stripAnsi(s.error.message).split("\n").slice(0, 6)) out.push(`${"  ".repeat(depth + 2)}${line}`);
      }
      walk(s.children, depth + 1);
    }
  };
  walk(tree, 0);

  const errors = runner.filter((e) => e.type === "error");
  if (errors.length) {
    out.push("", "## Test error");
    for (const e of errors) out.push(stripAnsi(e.message).split("\n").slice(0, 30).join("\n"));
  }

  const consoleLines = browser.filter((e) => e.type === "console" && (e.messageType === "error" || e.messageType === "warning"));
  if (consoleLines.length) {
    out.push("", "## Console errors and warnings");
    for (const e of consoleLines.slice(0, 30)) out.push(`${at(e.time)} [${e.messageType}] ${e.text.slice(0, 300)}${e.location?.url ? `  (${e.location.url})` : ""}`);
  }

  const failed = network.map((n) => n.snapshot).filter((s) => s.response?.status >= 400 || s._failureText);
  if (failed.length) {
    out.push("", "## Failed requests");
    for (const s of failed.slice(0, 30)) out.push(`${s.request.method} ${s.request.url} → ${s._failureText ?? s.response.status}`);
  }

  // The frame on screen when the first failing step ended (or the last frame).
  const firstError = all.filter((s) => s.error && !s.children?.some((c) => c.error)).sort((a, b) => a.startTime - b.startTime)[0];
  const frames = browser.filter((e) => e.type === "screencast-frame").sort((a, b) => a.timestamp - b.timestamp);
  const cutoff = firstError?.endTime ?? Infinity;
  const frame = frames.filter((f) => f.timestamp <= cutoff).at(-1) ?? frames.at(-1);
  out.push("", "## Look closer");
  // Frames and attachments live at resources/<sha1> (Playwright ≤ 1.61) or at their own `file` path (later).
  const where = (a) => (a.sha1 ? join(dir, "resources", a.sha1) : a.file ? join(dir, a.file) : null);
  if (frame) out.push(`Screenshot ${firstError ? "at the failure" : "at the end"} (${at(frame.timestamp)}): ${where(frame)}`);
  const attachments = all.flatMap((s) => s.attachments ?? []).filter((a) => where(a) && existsSync(where(a)));
  const shots = attachments.filter((a) => a.contentType?.startsWith("image/"));
  if (shots.length) {
    out.push("Checkpoint screenshots (what the reviewer is shown at each step):");
    for (const a of shots) out.push(`  ${a.name}: ${where(a)}`);
  }
  const context = attachments.find((a) => a.name === "error-context");
  if (context) out.push(`Page snapshot at the failure (aria YAML): ${where(context)}`);
  out.push(`Extracted trace: ${dir}`);
  return out.join("\n");
}

async function main() {
  const input = process.argv[2];
  if (!input) {
    console.error("usage: node scripts/trace-digest.mjs <trace.zip | dir | https URL>");
    process.exit(2);
  }
  let zip = input;
  if (/^https?:\/\//.test(input)) {
    const res = await fetch(input);
    if (!res.ok) throw new Error(`download: ${res.status} (presigned links expire after 3 days)`);
    zip = join(mkdtempSync(join(tmpdir(), "trace-")), "trace.zip");
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  }
  let dir = zip;
  if (!statSync(zip).isDirectory()) {
    dir = mkdtempSync(join(tmpdir(), "trace-x-"));
    execFileSync("unzip", ["-q", "-o", zip, "-d", dir]);
  }
  console.log(digest(dir));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
