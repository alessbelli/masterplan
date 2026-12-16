#!/usr/bin/env node
/**
 * The rule behind "Human proof" (product-builder guidance/04): a PR that adds
 * or changes an e2e spec must show one of those specs passing, as a trace link
 * in its description. Runs in CI right after scripts/share-traces.mjs has
 * filled the description's proof block, and fails the job when:
 *
 *   - the PR changes e2e specs but its description has no proof block, or
 *   - no proof block holds a passing trace (✅) of one of the changed specs.
 *
 * Usage (CI, pull_request only): node scripts/check-proof.mjs
 *
 * Env:
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER  read the PR's files and body
 *   PROOF_SPECS  regex for spec paths; default ^e2e/.+\.spec\.[cm]?[jt]sx?$
 *   R2_TRACES_ACCESS_KEY_ID  without it no links can exist (forks, missing
 *     secrets), so the check only warns
 */

const BLOCK = /<!-- trace-proof:\s*(.+?)\s*-->([\s\S]*?)<!-- \/trace-proof -->/g;
/** share-traces.mjs writes "✅ passed · `<project>` <file> ·" (no project tag for the unnamed default) under each link. */
const PASSED = /✅ passed · (?:`[^`]*` )?(\S+) ·/g;

/**
 * Whether `body` proves one of `changedSpecs` (repo-relative paths). Trace
 * files are relative to the Playwright config, so they match path suffixes.
 */
export function proofVerdict(body, changedSpecs) {
  if (!changedSpecs.length) return { ok: true, reason: "No e2e spec changed; no proof needed." };
  const blocks = [...(body ?? "").matchAll(BLOCK)];
  const list = changedSpecs.map((f) => `  - ${f}`).join("\n");
  if (!blocks.length) {
    return {
      ok: false,
      reason:
        `This PR changes e2e specs:\n${list}\n` +
        "Add a Proof section to the description naming one of them:\n" +
        "  <!-- trace-proof: <part of the test title> -->\n  _CI fills this in._\n  <!-- /trace-proof -->\n" +
        "then re-run this job. CI fills the block with the trace link.",
    };
  }
  const passed = blocks.flatMap((b) => [...b[2].matchAll(PASSED)].map((m) => m[1]));
  const proven = passed.filter((file) => changedSpecs.some((s) => s === file || s.endsWith(`/${file}`)));
  if (proven.length) return { ok: true, reason: `Proof: a passing trace of ${proven[0]}.` };
  return {
    ok: false,
    reason: passed.length
      ? `The proof block shows ${passed.join(", ")}, but none of the changed specs:\n${list}\nName one of them in <!-- trace-proof: … -->.`
      : `The proof block has no passing trace (it names ${blocks.map((b) => `"${b[1]}"`).join(", ")}). ` +
        `Make it match one of the changed specs' titles, and make that spec pass:\n${list}`,
  };
}

async function main() {
  const env = process.env;
  if (!env.PR_NUMBER) return console.log("Not a pull request; no proof needed.");
  const re = new RegExp(env.PROOF_SPECS || "^e2e/.+\\.spec\\.[cm]?[jt]sx?$");
  const api = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/pulls/${env.PR_NUMBER}`;
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "check-proof" };

  const changed = [];
  for (let page = 1; page <= 30; page++) {
    const res = await fetch(`${api}/files?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`list PR files: ${res.status} ${await res.text()}`);
    const files = await res.json();
    changed.push(...files.filter((f) => f.status !== "removed" && re.test(f.filename)).map((f) => f.filename));
    if (files.length < 100) break;
  }
  if (changed.length && !env.R2_TRACES_ACCESS_KEY_ID) {
    console.log(`::warning::This PR changes e2e specs, but the R2_TRACES_* secrets aren't available here, so no trace link can be checked.`);
    return;
  }
  const pr = await fetch(api, { headers });
  if (!pr.ok) throw new Error(`read PR: ${pr.status} ${await pr.text()}`);
  const verdict = proofVerdict((await pr.json()).body, changed);
  if (verdict.ok) return console.log(verdict.reason);
  console.log(`::error title=Missing trace proof::${verdict.reason.split("\n")[0]}`);
  console.error(verdict.reason);
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
