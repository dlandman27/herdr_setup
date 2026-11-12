// The ticket window (pr-review) can't import from the board's folder, so it carries a copy of the
// board's look. They must stay the same file.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("pr-review/look.js is the board's look.js", () => {
  const read = (p) => readFileSync(new URL(`../mods/${p}`, import.meta.url), "utf8");
  assert.equal(read("pr-review/look.js"), read("pipeline-board/look.js"));
});
