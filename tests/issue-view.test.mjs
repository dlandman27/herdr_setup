import { test } from "node:test";
import assert from "node:assert/strict";
import { threads, historyLine, relationRows, resourceRows } from "../mods/pr-review/issue-view.js";

test("threads group replies under their root, oldest first (PLAT-744's Slack thread)", () => {
  const out = threads([
    { id: "r2", createdAt: "2026-09-29T20:29:25Z", parent: { id: "root" }, user: null, botActor: { name: "Slack" }, externalUser: { name: "Linear" }, body: "connected" },
    { id: "root", createdAt: "2026-09-29T20:25:00Z", parent: null, user: { name: "Scott Loiselle" }, body: "thread" },
    { id: "r1", createdAt: "2026-09-29T20:25:50Z", parent: { id: "root" }, user: { name: "kielan" }, body: "edge case" },
    { id: "lone", createdAt: "2026-10-26T18:00:59Z", parent: { id: "missing" }, user: { name: "Chalkboard Bot" }, body: "deployed" },
  ]);
  assert.deepEqual(out.map((c) => c.id), ["root", "lone"]);
  assert.deepEqual(out[0].replies.map((c) => [c.id, c.who, c.via]), [["r1", "kielan", null], ["r2", "Slack", "Slack"]]);
});

test("history lines", () => {
  assert.equal(historyLine({ actor: null, botActor: { name: "Linear" }, fromCycle: { number: 6 }, toCycle: { number: 7 } }), "Linear moved it to Cycle 7");
  assert.equal(historyLine({ actor: { name: "Chalkboard Bot" }, addedLabels: [{ name: "mobile 2.9.1" }, { name: "mobile 2.9.2" }] }), "Chalkboard Bot added mobile 2.9.1 and mobile 2.9.2");
  assert.equal(historyLine({ actor: { name: "Scott" }, fromState: { name: "Todo" }, toState: { name: "In Progress" } }), "Scott changed status from Todo to In Progress");
  assert.equal(historyLine({ actor: { name: "Scott" }, removedLabels: [{ name: "Bug" }] }), "Scott removed Bug");
  assert.equal(historyLine({ actor: { name: "Scott" } }), null);
});

test("relation rows", () => {
  const rows = relationRows({
    relations: { nodes: [{ type: "blocks", relatedIssue: { identifier: "PLAT-2", title: "b", state: { name: "Todo" } } },
                         { type: "duplicate", relatedIssue: { identifier: "PLAT-548", title: "d", state: { name: "Done" } } }] },
    inverseRelations: { nodes: [{ type: "blocks", issue: { identifier: "PLAT-1", title: "a", state: { name: "In Progress" } } },
                                { type: "related", issue: { identifier: "PLAT-9", title: "r", state: { name: "Todo" } } }] },
  });
  assert.deepEqual(rows.map((r) => [r.kind, r.id]), [["Blocked by", "PLAT-1"], ["Blocks", "PLAT-2"], ["Related", "PLAT-9"], ["Duplicate of", "PLAT-548"]]);
});

test("resource rows skip GitHub PRs", () => {
  assert.deepEqual(resourceRows({ nodes: [
    { title: "fix(plat-744)", url: "https://github.com/ChalkboardHQ/taild-mobile/pull/9667", sourceType: "github" },
    { title: "Intercom #215476530539459", url: "https://app.intercom.com/x", sourceType: "intercom" },
  ] }), [{ title: "Intercom #215476530539459", url: "https://app.intercom.com/x", source: "intercom" }]);
});
