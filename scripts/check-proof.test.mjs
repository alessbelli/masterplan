import assert from "node:assert/strict";
import { test } from "node:test";
import { proofVerdict } from "./check-proof.mjs";

const filled = (file, status = "✅ passed") =>
  `<!-- trace-proof: gallery -->\n**[▶ Open the trace: gallery lists](https://v)**  \n<sub>${status} · \`app\` ${file} · [run](https://r) · \`abc1234\` · link expires 2026-11-01 12:00 UTC</sub>\n<!-- /trace-proof -->`;

test("no changed spec, no proof needed", () => {
  assert.equal(proofVerdict("", []).ok, true);
});

test("a changed spec without a proof block fails, naming the spec and the fix", () => {
  const v = proofVerdict("## What\nstuff", ["e2e/app/gallery.spec.ts"]);
  assert.equal(v.ok, false);
  assert.match(v.reason, /e2e\/app\/gallery\.spec\.ts/);
  assert.match(v.reason, /<!-- trace-proof:/);
});

test("a passing trace of a changed spec passes, matching the path by suffix", () => {
  assert.equal(proofVerdict(filled("app/gallery.spec.ts"), ["e2e/app/gallery.spec.ts"]).ok, true);
  assert.equal(proofVerdict(filled("gallery.spec.ts"), ["e2e/app/gallery.spec.ts"]).ok, true);
});

test("an unfilled, unmatched, failing or unrelated block fails", () => {
  const changed = ["e2e/app/gallery.spec.ts"];
  assert.match(proofVerdict("<!-- trace-proof: gallery -->\n_CI fills this in._\n<!-- /trace-proof -->", changed).reason, /no passing trace/);
  assert.equal(proofVerdict(filled("app/gallery.spec.ts", "❌ failed"), changed).ok, false);
  assert.match(proofVerdict(filled("app/other.spec.ts"), changed).reason, /none of the changed specs/);
  assert.equal(proofVerdict(filled("app/xgallery.spec.ts"), changed).ok, false);
});

test("a trace line without a project tag (the unnamed default project) still counts", () => {
  const body = "<!-- trace-proof: yum -->\n**[▶ Open the trace: yum](https://v)**  \n<sub>✅ passed · cook-share-remix.spec.ts · [run](https://r) · `abc1234` · link expires 2026-11-01 12:00 UTC</sub>\n<!-- /trace-proof -->";
  assert.equal(proofVerdict(body, ["e2e/app/cook-share-remix.spec.ts"]).ok, true);
});
