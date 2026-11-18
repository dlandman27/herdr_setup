// The board's look: shadcn/ui's neutral dark theme (ui.shadcn.com, v4), mapped onto the names the
// board already uses. docs/ui-system.md has the rules (which token for what). Surfaces and text come from shadcn; the status colors (one per pipeline
// state) are the board's own and stay as they were. ui.js builds shadcn's components from these.
export const O = {
  bg: "#0a0a0a",          // background
  sidebar: "#0a0a0a",     // background (graph canvas)
  card: "#141518",        // card (Coucou's)
  cardHover: "#1a1c20",   // card, hovered
  cardEdge: "#ffffff0a",  // a card's hairline edge (Coucou: white 3.5%)
  pill: "#1d1f23",        // a selected tab / chip capsule (Coucou's)
  muted: "#262626",       // muted / secondary / accent
  popover: "#171717",     // popover
  border: "#ffffff1a",    // border (white 10%)
  input: "#ffffff26",     // input (white 15%)
  hover: "#ffffff0f",     // accent wash for hovered rows
  fg: "#f5f6f8",          // foreground (Coucou's)
  mutedFg: "#8e939c",     // muted-foreground (Coucou's)
  passive: "#737373",     // ring / disabled text
  primary: "#e5e5e5", primaryFg: "#171717",
  rail: "#0f0f0f",         // the Hive sidebar's surface
  borderStrong: "#ffffff40", // a hovered control's border
  working: "#60a5fa", needs: "#f06445", validating: "#facc15", review: "#f59e0b", ready: "#4ade80", failed: "#ff6467",
  violet: "#a78bfa",
  // The hive's gold: queens, the queen button, project progress.
  gold: "#f2b33d", goldHover: "#f7c562", goldFg: "#1a1206", goldMutedFg: "#4a3510", goldSoft: "#fff3d6", goldDeep: "#c98a1b",
};

// One colour per job, on its bees' hats and wherever the job is named (strip, lists, popouts, cards).
// Kept apart from the status colours above: a job colour says who, a status colour says how it's going.
export const JOB_COLOR = {
  queen: O.gold, captain: "#818cf8", shepherd: "#34d399", builder: "#fb923c", qa: "#c084fc", release: "#22d3ee", monitor: "#a3e635", assistant: "#f472b6", scout: "#d6a86a", mobile: "#60a5fa",
};

// The one type scale. Everything uses these; nothing in between.
//   xs: meta, mono IDs, labels, badges · sm: secondary text, buttons · base: body, rows
//   md: card titles · lg: page titles · xl: big numbers
export const T = { xs: 11, sm: 12, base: 13, md: 14, lg: 16, xl: 22 };
// Corner radius: xs for swatches, sm for small controls and chips, md for buttons and inputs,
// lg for panels and windows, card (20) for cards (Coucou's); round things use rounded_full().
export const R = { xs: 2, sm: 6, md: 8, lg: 12, card: 20 };
export const SANS = "Geist";
export const MONO = "Geist Mono";

// Each column's swatch and heading color.
export const COLUMN_COLOR = {
  todo: O.passive, build: O.working, alpha: O.violet, approval: O.review, beta: O.validating, ready: O.ready,
  preparing: O.review, ship: O.needs, releasing: O.working, shipped: O.passive,
};

const VALIDATING = new Set(["ci-running", "qa-alpha", "qa-beta", "waiting-game", "deploying-alpha", "deploying-beta", "shipping", "monitoring"]);
const FAILED = new Set(["ci-failing", "qa-alpha-failed", "qa-beta-failed", "escalated"]);
const REVIEWING = new Set(["awaiting-approvals", "tested-awaiting-approval", "changes-requested"]);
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
