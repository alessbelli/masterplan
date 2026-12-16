import assert from "node:assert/strict";
import { test } from "node:test";
import { steps } from "./trace-digest.mjs";

const before = (callId, method, title, startTime, parentId) => ({ type: "before", callId, method, title, startTime, parentId });
const after = (callId, endTime, error) => ({ type: "after", callId, endTime, ...(error && { error: { message: error } }) });

test("hooks and fixtures drop out unless something inside them failed", () => {
  const { tree } = steps([
    before("hook@1", "hook", "Before Hooks", 0),
    before("fixture@2", "fixture", 'Fixture "page"', 1, "hook@1"),
    after("fixture@2", 2),
    after("hook@1", 3),
    before("pw:api@3", "pw:api", "Click", 4),
    after("pw:api@3", 5),
    before("test.step@4", "test.step", "total is shown", 6),
    before("expect@5", "expect", 'Expect "toHaveText"', 7, "test.step@4"),
    after("expect@5", 8, "boom"),
    after("test.step@4", 9, "boom"),
    before("hook@6", "hook", "After Hooks", 10),
    before("pw:api@7", "pw:api", "Close context", 11, "hook@6"),
    after("pw:api@7", 12, "context gone"),
    after("hook@6", 13),
  ]);
  const shape = (list) => list.map((s) => [s.title, ...(s.children.length ? [shape(s.children)] : [])]);
  assert.deepEqual(shape(tree), [["Click"], ["total is shown", [['Expect "toHaveText"']]], ["Close context"]]);
});
