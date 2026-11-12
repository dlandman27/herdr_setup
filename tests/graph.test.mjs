import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutGraph, chain, CARD } from "../mods/pipeline-board/graph.js";

// New User Offer's real shape (12 Nov): 1120 unblocks 1121-1123; 1115 waits on six.
const NUO = [
  { id: "PLAT-1118", milestone: "M0: Infrastructure" },
  { id: "PLAT-1119", milestone: "M0: Infrastructure", by: ["PLAT-1118"] },
  { id: "PLAT-1099", milestone: "M1: Banner" },
  { id: "PLAT-1104", milestone: "M1: Banner", by: ["PLAT-1099"] },
  { id: "PLAT-1082", milestone: "M2: Cards" },
  { id: "PLAT-1120", milestone: "M2: Cards" },
  { id: "PLAT-1121", milestone: "M2: Cards", by: ["PLAT-1120", "PLAT-1082"] },
  { id: "PLAT-1122", milestone: "M2: Cards", by: ["PLAT-1120", "PLAT-1117"] },
  { id: "PLAT-1112", milestone: "M3: Cutover", by: ["PLAT-1121"] },
  { id: "PLAT-1115", milestone: "M3: Cutover", by: ["PLAT-1122", "PLAT-1119", "PLAT-1104", "PLAT-1112"] },
  { id: "PLAT-1116", milestone: "M4: Cleanup" },
];

test("depth: a ticket sits right of everything it waits on", () => {
  const g = layoutGraph(NUO);
  assert.equal(g.depth["PLAT-1120"], 0);
  assert.equal(g.depth["PLAT-1121"], 1);
  assert.equal(g.depth["PLAT-1112"], 2);
  assert.equal(g.depth["PLAT-1115"], 3);
  assert.equal(g.depth["PLAT-1122"], 1); // PLAT-1117 isn't in the graph (shipped): ignored
  for (const x of NUO) for (const b of x.by ?? []) if (g.cards[b]) assert.ok(g.cards[b].x < g.cards[x.id].x);
});

test("lanes in milestone order, cards never overlap", () => {
  const g = layoutGraph(NUO);
  assert.deepEqual(g.lanes.map((l) => l.name.split(":")[0]), ["M0", "M1", "M2", "M3", "M4"]);
  const cs = Object.values(g.cards);
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    const a = cs[i], b = cs[j];
    assert.ok(Math.abs(a.x - b.x) >= CARD.w || Math.abs(a.y - b.y) >= CARD.h, "cards overlap");
  }
  for (const c of cs) assert.ok(c.x + CARD.w <= g.width && c.y + CARD.h <= g.height);
});

test("edges join the blocker's right edge to the blocked card's left edge", () => {
  const g = layoutGraph(NUO);
  const e = g.edges.find((x) => x.from === "PLAT-1120" && x.to === "PLAT-1121");
  assert.equal(e.segs[0].x, g.cards["PLAT-1120"].x + CARD.w);
  assert.equal(e.segs[2].x + e.segs[2].w, g.cards["PLAT-1121"].x);
  assert.equal(g.edges.filter((x) => x.to === "PLAT-1115").length, 4);
});

test("chain walks all the way both ways", () => {
  const { up, down } = chain(NUO, "PLAT-1121");
  assert.deepEqual([...up].sort(), ["PLAT-1082", "PLAT-1120"]);
  assert.deepEqual([...down].sort(), ["PLAT-1112", "PLAT-1115"]);
});

test("a cycle doesn't hang it", () => {
  const g = layoutGraph([{ id: "A", by: ["B"] }, { id: "B", by: ["A"] }]);
  assert.equal(Object.keys(g.cards).length, 2);
});
