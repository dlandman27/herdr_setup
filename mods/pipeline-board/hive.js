// Pure maths for the project hives: where each cell sits, what fill it gets, which projects there
// are. No herdr imports, so node can test it (tests/hive.test.mjs).
const SQ3 = Math.sqrt(3);
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

// Honey rises with the pipeline: empty comb for Todo, capped when shipped.
export const LEVEL = { todo: 0, build: 30, alpha: 55, approval: 65, beta: 75, ready: 90, preparing: 90, ship: 90, releasing: 90, shipped: 100 };

export function projectSlug(name) {
  return (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function milestoneShort(name) {
  const m = /^(M\d+)\b/.exec(name ?? "");
  return m ? m[1] : name ?? "";
}

// The projects Dylan has open tickets in, by name.
export function projectsOf(issues) {
  return [...new Set((issues ?? []).map((i) => i?.project?.name).filter(Boolean))].sort();
}

// Axial hex coordinates, centre first (the queen), then ring after ring.
export function spiral(n) {
  const out = [[0, 0]];
  for (let k = 1; out.length < n + 1; k++) {
    let q = -k, r = k;
    for (let i = 0; i < 6; i++) for (let j = 0; j < k; j++) { out.push([q, r]); q += DIRS[i][0]; r += DIRS[i][1]; }
  }
  return out.slice(0, n + 1);
}

// Top-left corners of n cells around the queen, for pointy-top hexes `size` px tall (radius size/2),
// with `gap` px between neighbours. Returns { queen, cells: [{x, y}], width, height, w, h }.
export function layout(n, size, gap = 4) {
  const r = (size + gap) / 2;
  const w = (size * SQ3) / 2, h = size;
  const centres = spiral(n).map(([q, rr]) => [r * SQ3 * (q + rr / 2), r * 1.5 * rr]);
  const minX = Math.min(...centres.map((c) => c[0])) - w / 2, minY = Math.min(...centres.map((c) => c[1])) - h / 2;
  const maxX = Math.max(...centres.map((c) => c[0])) + w / 2, maxY = Math.max(...centres.map((c) => c[1])) + h / 2;
  const box = centres.map(([x, y]) => ({ x: Math.round(x - w / 2 - minX), y: Math.round(y - h / 2 - minY) }));
  return { queen: box[0], cells: box.slice(1), width: Math.ceil(maxX - minX), height: Math.ceil(maxY - minY), w: Math.round(w), h };
}

// The pipeline's phases in order. A ticket sent back to rework (building, CI) after reaching a later
// phase stays in the furthest phase it reached: it's still that far along, just being redone.
export const PHASE_ORDER = ["todo", "build", "alpha", "approval", "beta", "ready", "preparing", "ship", "releasing", "shipped"];

export function ledgerPhase(t, stagePhase) {
  const now = stagePhase[t.stage];
  if (now !== "build") return { phase: now, rework: false };
  const reached = (t.history ?? []).map((h) => stagePhase[h.stage]).filter(Boolean)
    .reduce((best, ph) => (PHASE_ORDER.indexOf(ph) > PHASE_ORDER.indexOf(best) ? ph : best), "build");
  // Rework never shows past alpha's neighbours as shipped: a rebuild means it isn't released.
  const furthest = reached === "shipped" ? "ready" : reached;
  return { phase: furthest, rework: furthest !== "build" };
}

// A project ticket's pipeline phase: the ledger's stage when tracked, else its Linear status.
export function phaseOf(t, ledger, stagePhase, byLinear) {
  if (t.done) return "shipped";
  const led = ledger?.[t.id];
  if (led) return ledgerPhase(led, stagePhase).phase ?? "build";
  return byLinear[t.state] ?? (t.type === "started" ? "build" : "todo");
}

// The fill asset for a phase, or null for an empty comb.
export function fillAsset(phase) {
  const l = LEVEL[phase] ?? 0;
  return l ? `fill-${l}` : null;
}
