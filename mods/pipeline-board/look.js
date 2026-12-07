// The board's look: shadcn/ui's neutral dark theme (ui.shadcn.com, v4), mapped onto the names the
// board already uses. docs/ui-system.md has the rules (which token for what, and where squiggles go). Surfaces and text come from shadcn; the status colors (one per pipeline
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
export const R = { xs: 2, sm: 6, md: 8, lg: 12, card: 12, box: 18 }; // card = lg; box: a page's main container, as round as the side panels (the layout's 18)
export const SANS = "Geist";
export const MONO = "Geist Mono";

// Each column's swatch and heading color.
export const COLUMN_COLOR = {
  todo: O.passive, build: O.working, alpha: O.violet, approval: O.review, beta: O.validating, ready: O.ready,
  preparing: O.review, ship: O.needs, releasing: O.working, shipped: O.passive,
  review: O.violet, release: O.ready,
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

// ── Light and dark ──────────────────────────────────────────────────────────────────────────────
// O, N and COLUMN_COLOR are filled in place, so everything that reads them at draw time follows.
// `ink` is text drawn straight on a page's backdrop: white in both modes (the backdrops don't change). Herdr's theme says which: its background is light or dark (it follows macOS when the
// appearance setting is System).
export const N = { 950: "#0a0a0a", 900: "#171717", 800: "#262626", 700: "#404040" };

// The squiggle palette (docs/ui-system.md, Squiggles): what each wavy colour means. Brighter on dark,
// deeper on light so they read on white cards. applyMode swaps them with the rest.
//   you: your messages, your pictures waiting, the box while you type, Send
//   quiet: tool calls and picture frames (faded, never competes with the conversation)
//   more: show more, ↓ Latest, the working dots, Claude's pictures
//   move: going somewhere else (load earlier, subagents, parent session)
export const SQ = { you: "#f59e0b", quiet: "#7f9e9b", more: "#7dd3fc", move: "#c084fc" };
const DARK_SQ = { ...SQ };
const LIGHT_SQ = { you: "#d97706", quiet: "#5b7a77", more: "#0284c7", move: "#9333ea" };
const DARK = { ...O, ink: "#ffffff" };
const DARK_N = { ...N };
const LIGHT = {
  ...DARK,
  bg: "#ffffff", sidebar: "#fafafa", card: "#ffffff", cardHover: "#f4f4f5", cardEdge: "#00000012", pill: "#f4f4f5",
  muted: "#ececee", popover: "#ffffff", border: "#0000001a", input: "#00000026", hover: "#0000000a",
  fg: "#18181b", mutedFg: "#52525b", passive: "#8a8a92", primary: "#18181b", primaryFg: "#fafafa",
  rail: "#f7f7f8", borderStrong: "#00000040",
  working: "#2563eb", needs: "#e5533c", validating: "#b98a00", review: "#d97706", ready: "#16a34a", failed: "#dc2626", violet: "#7c3aed",
  gold: "#d99a1e", goldDeep: "#b07812",
  // Backdrops keep their colours in light mode (only cards and panels go light), so text straight on
  // the backdrop stays white.
  ink: "#ffffff",
};
const LIGHT_N = { 950: "#ffffff", 900: "#ffffff", 800: "#f1f1f3", 700: "#e2e2e6" };
let lightNow = null;

const hexLum = (hex) => {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex ?? ""));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

// Whether Herdr's current theme is light (its terminal background).
// (By the text colour: the pipeline layout pins "background" dark whatever the appearance, so a
// light theme's background can still read dark. Dark ink means a light theme.)
export function themeIsLight(theme) { return theme?.foreground ? hexLum(theme.foreground) < 0.5 : hexLum(theme?.background ?? theme?.canvas) > 0.5; }

// Switches the palette (cheap when nothing changed). Returns whether it's light.
export function applyMode(light) {
  if (light === lightNow) return light;
  lightNow = light;
  Object.assign(O, light ? LIGHT : DARK);
  Object.assign(N, light ? LIGHT_N : DARK_N);
  Object.assign(SQ, light ? LIGHT_SQ : DARK_SQ);
  Object.assign(COLUMN_COLOR, {
    todo: O.passive, build: O.working, alpha: O.violet, approval: O.review, beta: O.validating, ready: O.ready,
    preparing: O.review, ship: O.needs, releasing: O.working, shipped: O.passive,
  review: O.violet, release: O.ready,
  });
  return light;
}
export const isLight = () => Boolean(lightNow);
applyMode(false);
