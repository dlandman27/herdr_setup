// The board's look, after Orchestrator (orchestrator.inc): near-neutral dark surfaces with a faint
// blue cast, hairline borders, Geist for text and a mono for metadata, and one color per status.
export const O = {
  bg: "#181819", sidebar: "#111212", card: "#212223", cardHover: "#262728", muted: "#2c2d2d", popover: "#2d2e2f",
  border: "#ffffff12", hover: "#ffffff0d", fg: "#f4f5f6", mutedFg: "#a4a5a6", passive: "#5d5d5d",
  primary: "#dddedf", primaryFg: "#181819",
  working: "#60a5fa", needs: "#f06445", validating: "#facc15", review: "#f59e0b", ready: "#4ade80", failed: "#ff6467",
  violet: "#a78bfa",
};
export const SANS = "Geist";
export const MONO = "Geist Mono";

// Each column's swatch and heading color.
export const COLUMN_COLOR = {
  todo: O.passive, build: O.working, alpha: O.violet, beta: O.validating, ready: O.ready,
  preparing: O.review, ship: O.needs, releasing: O.working, shipped: O.passive,
};

const VALIDATING = new Set(["ci-running", "qa-alpha", "qa-beta", "waiting-game", "deploying-alpha", "deploying-beta", "shipping", "monitoring"]);
const FAILED = new Set(["ci-failing", "qa-alpha-failed", "qa-beta-failed", "escalated"]);
const REVIEWING = new Set(["awaiting-approvals", "changes-requested"]);
const READY = new Set(["ready-for-prod", "alpha-verified", "beta-verified", "released"]);

// A card's status color: needs you, failed, checking, in review, ready, or working.
export function statusColor(c) {
  if (c.you) return O.needs;
  if (c.stuck || c.botDown || FAILED.has(c.stage)) return O.failed;
  if (!c.tracked) return O.passive;
  if (VALIDATING.has(c.stage)) return O.validating;
  if (REVIEWING.has(c.stage)) return O.review;
  if (READY.has(c.stage)) return O.ready;
  return O.working;
}
