import assert from "node:assert/strict";
import { test } from "node:test";
import { MARKER, bucketUrl, collectTraces, fillLinks, fillProof, proofNeedles, renderMarkdown, selectTraces, viewerUrl } from "./share-traces.mjs";

const result = (status, dir, extra = {}) => ({
  status,
  retry: 0,
  errors: status === "failed" ? [{ message: "\u001b[2mexpect(\u001b[22mlocator).toHaveText(expected) failed\n\nLocator: #t" }] : [],
  attachments: [{ name: "trace", contentType: "application/zip", path: `/w/e2e/traces/tmp/${dir}/trace.zip` }],
  ...extra,
});
const report = {
  suites: [
    {
      title: "app/gallery.spec.ts",
      file: "app/gallery.spec.ts",
      specs: [{ title: "lists what you shared", file: "app/gallery.spec.ts", tests: [{ projectName: "app", results: [result("passed", "gallery-lists-app")] }] }],
      suites: [
        {
          title: "checkout",
          file: "app/gallery.spec.ts",
          specs: [
            { title: "shows the total", file: "app/gallery.spec.ts", tests: [{ projectName: "app", results: [result("failed", "gallery-checkout-total-app")] }] },
            { title: "no trace", file: "app/gallery.spec.ts", tests: [{ projectName: "app", results: [{ status: "skipped", attachments: [] }] }] },
          ],
        },
      ],
    },
  ],
};

test("every traced result is collected, failures first, with describe titles and a clean error", () => {
  const traces = collectTraces(report);
  assert.deepEqual(
    traces.map((t) => [t.status, t.title, t.slug, t.error]),
    [
      ["failed", "checkout › shows the total", "gallery-checkout-total-app", "expect(locator).toHaveText(expected) failed"],
      ["passed", "lists what you shared", "gallery-lists-app", null],
    ],
  );
});

test("the viewer link carries the presigned URL intact", () => {
  const zip = "https://acct.r2.cloudflarestorage.com/b/k.zip?X-Amz-Date=1&X-Amz-Signature=abc";
  assert.equal(new URL(viewerUrl(zip)).searchParams.get("trace"), zip);
});

test("the comment leads with failures and tucks passes away", () => {
  const traces = collectTraces(report).map((t) => ({ ...t, url: `https://z/${t.slug}.zip`, viewer: `https://v/${t.slug}` }));
  const md = renderMarkdown(traces, { runUrl: "https://gh/run/1", sha: "abcdef123", expiresAt: new Date("2026-11-01T12:00:00Z") });
  assert.ok(md.startsWith(MARKER));
  assert.match(md, /❌ 1 failed, ✅ 1 passed/);
  assert.match(md, /\[run\]\(https:\/\/gh\/run\/1\) · `abcdef1` · links expire 2026-11-01 12:00 UTC/);
  assert.ok(md.indexOf("shows the total") < md.indexOf("<details>"), "failure is outside the fold");
  assert.match(md, /\[view\]\(https:\/\/v\/gallery-lists-app\) · \[zip\]\(https:\/\/z\/gallery-lists-app\.zip\)/);
});

test("the dashboard's S3 API URL works with or without the bucket in it", () => {
  const acct = "https://acct.r2.cloudflarestorage.com";
  assert.equal(bucketUrl(acct), `${acct}/e2e-traces`);
  assert.equal(bucketUrl(`${acct}/`), `${acct}/e2e-traces`);
  assert.equal(bucketUrl(`${acct}/e2e-traces`), `${acct}/e2e-traces`);
  assert.equal(bucketUrl(`${acct}/other`, "e2e-traces"), `${acct}/other`);
  assert.equal(bucketUrl(acct, "mine"), `${acct}/mine`);
});

test("the PR description's proof block gets the named spec's trace, and refills on the next run", () => {
  const traces = collectTraces(report).map((t) => ({ ...t, viewer: `https://v/${t.slug}` }));
  const meta = { runUrl: "https://gh/run/1", sha: "abcdef123", expiresAt: new Date("2026-11-01T12:00:00Z") };
  const body = "## Proof\n<!-- trace-proof: Lists What -->\n_CI fills this in._\n<!-- /trace-proof -->\n\nLook for the tags.";
  const once = fillProof(body, traces, meta);
  assert.match(once, /\*\*\[▶ Open the trace: lists what you shared\]\(https:\/\/v\/gallery-lists-app\)\*\*/);
  assert.match(once, /✅ passed · `app` app\/gallery.spec.ts · \[run\]\(https:\/\/gh\/run\/1\)/);
  assert.ok(once.endsWith("<!-- /trace-proof -->\n\nLook for the tags."), "text around the block is kept");
  assert.doesNotMatch(once, /CI fills this in/);
  const again = fillProof(once, traces, { ...meta, runUrl: "https://gh/run/2" });
  assert.equal((again.match(/Open the trace/g) ?? []).length, 1);
  assert.match(again, /run\/2/);
  assert.match(fillProof(body.replace("Lists What", "nope"), traces, meta), /⚠️ No trace in this run matches `nope`/);
  assert.equal(fillProof("no block here", traces, meta), "no block here");
});

test("the unnamed default project gets no empty project tag", () => {
  const t = { project: "", file: "a.spec.ts", title: "a", status: "passed", slug: "a", viewer: "https://v/a", url: "https://z/a" };
  const meta = { runUrl: "https://gh/run/1", sha: "abcdef123", expiresAt: new Date("2026-11-01T12:00:00Z") };
  const md = renderMarkdown([t], meta);
  assert.doesNotMatch(md, /``/);
  const proof = fillProof("<!-- trace-proof: a -->\nx\n<!-- /trace-proof -->", [t], meta);
  assert.match(proof, /✅ passed · a\.spec\.ts · \[run\]/);
});

test("TRACES_SCOPE=failed keeps failures and the passes a proof block names", () => {
  const traces = collectTraces(report);
  const failed = traces.filter((t) => t.status !== "passed" && t.status !== "skipped");
  const passed = traces.filter((t) => t.status === "passed");
  assert.ok(failed.length && passed.length, "fixture has both");
  assert.equal(selectTraces(traces, []).length, failed.length);
  const needles = proofNeedles("<!-- trace-proof: Lists What -->\nx\n<!-- /trace-proof -->");
  assert.deepEqual(needles, ["lists what"]);
  const kept = selectTraces(traces, needles);
  assert.equal(kept.length, failed.length + 1);
  assert.deepEqual(proofNeedles(null), []);
});

test("the trace-links block lists every kept trace and refills", () => {
  const traces = collectTraces(report).map((t) => ({ ...t, viewer: `https://v/${t.slug}` }));
  const meta = { runUrl: "https://gh/run/1", sha: "abcdef123", expiresAt: new Date("2026-11-01T12:00:00Z") };
  const body = "a\n<!-- trace-links -->\n_x_\n<!-- /trace-links -->\nb";
  const once = fillLinks(body, traces, meta);
  assert.equal((once.match(/\]\(https:\/\/v\//g) ?? []).length, traces.length);
  assert.ok(once.startsWith("a\n") && once.endsWith("\nb"));
  assert.equal((fillLinks(once, traces, meta).match(/\]\(https:\/\/v\//g) ?? []).length, traces.length);
  assert.match(fillLinks(body, [], meta), /nothing to debug/);
});
