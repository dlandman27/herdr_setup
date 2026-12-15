// The board's look: shadcn/ui's neutral dark theme (ui.shadcn.com, v4), mapped onto the names the
// board already uses. docs/ui-system.md has the rules (which token for what, and where squiggles go). Surfaces and text come from shadcn; the status colors (one per pipeline
// state) are the board's own and stay as they were. ui.js builds shadcn's components from these.
export const O = {
  // Linear's palette (its dark theme): near-black chrome, grey cards, a white accent.
  bg: "#0f1011",          // background
  sidebar: "#08090a",     // background (graph canvas)
  page: "#08090a",        // a page's own background, under its cards (Linear: black, cards a grey above it)
  card: "#141516",        // card
  cardHover: "#1c1d1f",   // card, hovered
  cardEdge: "#ffffff0d",  // a card's hairline edge
  pill: "#1c1d1f",        // a selected tab / chip capsule
  muted: "#23252a",       // muted / secondary / accent
  popover: "#1c1d1f",     // popover
  border: "#23252a",      // border
  input: "#34343a",       // input
  hover: "#ffffff0a",     // accent wash for hovered rows
  fg: "#f7f8f8",          // foreground
  mutedFg: "#8a8f98",     // muted-foreground
  passive: "#62666d",     // ring / disabled text
  primary: "#f7f8f8", primaryFg: "#08090a", // the accent: white, dark text on it (monochrome, as Linear's quieter screens)
  rail: "#08090a",         // the Hive sidebar's surface
  borderStrong: "#3e3f46", // a hovered control's border
  working: "#4ea7fc", needs: "#fc7840", validating: "#f2c94c", review: "#f2994a", ready: "#4cb782", failed: "#eb5757",
  violet: "#5e6ad2",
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
  review: O.review, release: O.working, qa: O.violet, held: O.passive,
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
export const N = { 950: "#08090a", 900: "#141516", 800: "#23252a", 700: "#34343a" };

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
  bg: "#ffffff", sidebar: "#f9f9fa", page: "#f7f7f8", card: "#ffffff", cardHover: "#f4f5f8", cardEdge: "#0000000f", pill: "#f0f0f3",
  muted: "#ececef", popover: "#ffffff", border: "#e6e6e9", input: "#d9d9de", hover: "#00000008",
  fg: "#1f2023", mutedFg: "#6b6f76", passive: "#9a9ca3", primary: "#1f2023", primaryFg: "#ffffff",
  rail: "#f9f9fa", borderStrong: "#c9cad0",
  working: "#3b82d6", needs: "#e5622f", validating: "#c99a12", review: "#d9771f", ready: "#2f9e6c", failed: "#d64545", violet: "#5e6ad2",
  gold: "#d99a1e", goldDeep: "#b07812",
  // Backdrops keep their colours in light mode (only cards and panels go light), so text straight on
  // the backdrop stays white.
  ink: "#ffffff",
};
const LIGHT_N = { 950: "#ffffff", 900: "#ffffff", 800: "#f0f0f3", 700: "#e4e4e8" };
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
  review: O.review, release: O.working, qa: O.violet, held: O.passive,
  });
  return light;
}
export const isLight = () => Boolean(lightNow);
applyMode(false);
