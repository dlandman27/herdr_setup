// The board's look: shadcn/ui's neutral dark theme (ui.shadcn.com, v4), mapped onto the names the
// board already uses. Surfaces and text come from shadcn; the status colors (one per pipeline
// state) are the board's own and stay as they were. ui.js builds shadcn's components from these.
export const O = {
  bg: "#0a0a0a",          // background
  sidebar: "#0a0a0a",     // background (graph canvas)
  card: "#171717",        // card
  cardHover: "#1f1f1f",   // card, hovered
  muted: "#262626",       // muted / secondary / accent
  popover: "#171717",     // popover
  border: "#ffffff1a",    // border (white 10%)
  input: "#ffffff26",     // input (white 15%)
  hover: "#ffffff0f",     // accent wash for hovered rows
  fg: "#fafafa",          // foreground
  mutedFg: "#a1a1a1",     // muted-foreground
  passive: "#737373",     // ring / disabled text
  primary: "#e5e5e5", primaryFg: "#171717",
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
