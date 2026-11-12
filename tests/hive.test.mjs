import { test } from "node:test";
import assert from "node:assert/strict";
import { spiral, layout, phaseOf, fillAsset, projectSlug, milestoneShort, projectsOf, ledgerPhase } from "../mods/pipeline-board/hive.js";

test("spiral: queen, then ring 1 (6), then ring 2", () => {
  const s = spiral(7);
  assert.deepEqual(s[0], [0, 0]);
  assert.equal(new Set(s.slice(1, 7).map(String)).size, 6);
  for (const [q, r] of s.slice(1, 7)) assert.equal(Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)), 1);
  const [q, r] = s[7];
  assert.equal(Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)), 2);
});

test("layout: every cell inside the box, none overlapping, queen in the middle", () => {
  const L = layout(32, 60);
  const all = [L.queen, ...L.cells];
  assert.equal(L.cells.length, 32);
  for (const c of all) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + L.w <= L.width + 1 && c.y + L.h <= L.height + 1);
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
    assert.ok(d >= L.w, `cells ${i} and ${j} overlap`);
  }
  assert.ok(Math.abs(L.queen.x + L.w / 2 - L.width / 2) < L.w);
});

test("phase: ledger first, then Linear, done wins", () => {
  const stagePhase = { building: "build", "qa-alpha": "alpha", released: "shipped" };
  const byLinear = { Todo: "todo", Backlog: "todo", "Ready for QA": "beta" };
  assert.equal(phaseOf({ id: "A", state: "In Progress", type: "started" }, { A: { stage: "qa-alpha" } }, stagePhase, byLinear), "alpha");
  assert.equal(phaseOf({ id: "B", state: "Ready for QA", type: "started" }, {}, stagePhase, byLinear), "beta");
  assert.equal(phaseOf({ id: "C", state: "Weird", type: "started" }, {}, stagePhase, byLinear), "build");
  assert.equal(phaseOf({ id: "D", state: "Backlog", type: "backlog" }, {}, stagePhase, byLinear), "todo");
  assert.equal(phaseOf({ id: "E", done: true }, { E: { stage: "building" } }, stagePhase, byLinear), "shipped");
});

test("fill asset", () => {
  assert.equal(fillAsset("todo"), null);
  assert.equal(fillAsset("build"), "fill-30");
  assert.equal(fillAsset("shipped"), "fill-100");
});

test("names", () => {
  assert.equal(projectSlug("New User Offer: Unification"), "new-user-offer-unification");
  assert.equal(milestoneShort("M1: Banner in the app"), "M1");
  assert.equal(milestoneShort("Old plan: Deposit screen"), "Old plan: Deposit screen");
  assert.deepEqual(projectsOf([{ project: { name: "B" } }, { project: null }, { project: { name: "A" } }, { project: { name: "B" } }]), ["A", "B"]);
});

test("rework keeps the furthest phase reached (PLAT-1118: alpha-verified, then back to building and CI)", () => {
  const sp = { building: "build", "ci-running": "build", "review-alpha-pr": "alpha", "alpha-verified": "alpha", "awaiting-approvals": "alpha", "qa-beta": "beta", released: "shipped" };
  const t = { stage: "ci-running", history: [{ stage: "building" }, { stage: "review-alpha-pr" }, { stage: "alpha-verified" }, { stage: "building" }, { stage: "ci-running" }] };
  assert.deepEqual(ledgerPhase(t, sp), { phase: "alpha", rework: true });
  assert.deepEqual(ledgerPhase({ stage: "ci-running", history: [{ stage: "building" }, { stage: "ci-running" }] }, sp), { phase: "build", rework: false });
  assert.deepEqual(ledgerPhase({ stage: "awaiting-approvals", history: [] }, sp), { phase: "alpha", rework: false });
  assert.equal(phaseOf({ id: "X", state: "Code Review", type: "started" }, { X: t }, sp, {}), "alpha");
});
