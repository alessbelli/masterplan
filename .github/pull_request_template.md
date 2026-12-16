## What & why

<!-- What does this change do, and why? Link the issue: Closes #NN -->

## Proof

<!-- Required when this PR adds or changes an e2e spec (the "Proof check" CI
     step enforces it), and for anything else a user can see. Put part of the
     title of the one test that walks through the change after "trace-proof:";
     each CI run fills the block with that test's trace link. Then list what to
     check, by checkpoint name. Delete this section only if no spec changed and
     nothing visible changed. See product-builder guidance/04, "Human proof". -->
<!-- trace-proof: <part of the test title> -->
_CI fills this in with the trace link._
<!-- /trace-proof -->

**How to look:** open the trace, then the **Attachments** tab: one real
screenshot per checkpoint (`e2e/checkpoint.ts`), in order. Before asking for
review, `node scripts/trace-digest.mjs '<link>'` prints the screenshots' paths.

What you should see:

- [ ] **<checkpoint name>**: <what it looks like when it's right, quoting on-screen text>

**Failed traces:** CI keeps a trace only for failing tests (and the proof spec
above), for 3 days, and lists them here.

<!-- trace-links -->
_CI fills this in with every kept trace._
<!-- /trace-links -->

## How it was verified

- [ ] `pnpm typecheck`
- [ ] `pnpm test` (unit + handler, real local D1; script tests)
- [ ] `pnpm test:e2e` locally (if the web surface changed)

## Reviewer notes

<!-- Trade-offs, follow-ups. Flag any stack deviation that needs an ADR, any
     new migration (must work with the live code: expand, deploy, contract),
     and observability added for new failure modes. -->

## Checklist

- [ ] Branch off `main`; not committing to `main` directly.
- [ ] Ran the checks locally before pushing.
- [ ] CI is green.
- [ ] New migration? Its name is also in `src/migrations.ts`.
- [ ] Docs/ADRs updated if this changes structure or decisions.
