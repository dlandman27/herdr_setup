// Pure layout for a project's dependency graph: milestone lanes top to bottom, dependency depth left
// to right, elbow connectors made of plain boxes (what gpui can draw). No herdr imports, so node can
// test it (tests/graph.test.mjs).
export const CARD = { w: 236, h: 92 };
const LEFT = 176, COLGAP = 64, ROWGAP = 12, TOP = 34, LANE_PAD = 28;

const rank = (name) => { const m = /^M(\d+)\b/.exec(name ?? ""); return m ? Number(m[1]) : name ? 900 : 999; };

// items: [{ id, milestone, by: [ids it waits on] }]. Blockers not in items are ignored (done or
// outside the project). Returns { cards: {id: {x, y}}, edges: [{from, to, segs: [{x, y, w, h}]}],
// lanes: [{name, top, h}], heads: [{col, x}], depth, width, height }.
export function layoutGraph(items) {
  const byId = new Map(items.map((x) => [x.id, x]));
  const waits = (x) => (x.by ?? []).filter((b) => byId.has(b) && b !== x.id);
  // Depth = the longest chain of blockers before it, so a card sits right of all it waits on.
  // A cycle (shouldn't happen in Linear, but might) is cut where it's found.
  const depth = {};
  const visiting = new Set();
  const d = (x) => {
    if (depth[x.id] != null) return depth[x.id];
    if (visiting.has(x.id)) return 0;
    visiting.add(x.id);
    const ws = waits(x);
    depth[x.id] = ws.length ? 1 + Math.max(...ws.map((b) => d(byId.get(b)))) : 0;
    visiting.delete(x.id);
    return depth[x.id];
  };
  items.forEach(d);
  const cols = items.length ? Math.max(...Object.values(depth)) + 1 : 1;
  const laneNames = [...new Set(items.map((x) => x.milestone ?? null))].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)));
  const cards = {}, lanes = [];
  let y = TOP;
  for (const name of laneNames) {
    const per = {};
    for (const x of items.filter((i) => (i.milestone ?? null) === name).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))) {
      (per[depth[x.id]] ??= []).push(x);
    }
    const rows = Math.max(1, ...Object.values(per).map((a) => a.length));
    const h = rows * (CARD.h + ROWGAP) - ROWGAP + LANE_PAD;
    for (const [c, xs] of Object.entries(per)) xs.forEach((x, r) => { cards[x.id] = { x: LEFT + Number(c) * (CARD.w + COLGAP), y: y + 14 + r * (CARD.h + ROWGAP) }; });
    lanes.push({ name, top: y, h });
    y += h;
  }
  const edges = [];
  for (const x of items) for (const b of waits(x)) {
    const a = cards[b], z = cards[x.id];
    const x1 = a.x + CARD.w, y1 = Math.round(a.y + CARD.h / 2), x2 = z.x, y2 = Math.round(z.y + CARD.h / 2);
    // The vertical runs in the gap left of the blocked card, nudged per blocker depth so lines from
    // different columns don't sit on top of each other.
    const mid = x2 - COLGAP / 2 + (depth[b] % 3) * 6 - 6;
    edges.push({ from: b, to: x.id, segs: [
      { x: x1, y: y1 - 1, w: Math.max(0, mid - x1), h: 2 },
      { x: mid - 1, y: Math.min(y1, y2) - 1, w: 2, h: Math.abs(y2 - y1) + 2 },
      { x: mid, y: y2 - 1, w: Math.max(0, x2 - mid), h: 2 },
    ] });
  }
  return { cards, edges, lanes, depth, heads: Array.from({ length: cols }, (_, c) => ({ col: c, x: LEFT + c * (CARD.w + COLGAP) })),
    width: LEFT + cols * (CARD.w + COLGAP) - COLGAP + 24, height: y + 8 };
}

// Everything a ticket waits on (all the way back) and everything waiting on it (all the way on).
export function chain(items, id) {
  const byId = new Map(items.map((x) => [x.id, x]));
  const up = new Set(), down = new Set();
  const walkUp = (i) => (byId.get(i)?.by ?? []).filter((b) => byId.has(b)).forEach((b) => { if (!up.has(b)) { up.add(b); walkUp(b); } });
  const walkDown = (i) => items.filter((x) => (x.by ?? []).includes(i)).forEach((x) => { if (!down.has(x.id)) { down.add(x.id); walkDown(x.id); } });
  walkUp(id);
  walkDown(id);
  return { up, down };
}
