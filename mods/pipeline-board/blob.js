// Hive's blob characters: a soft squircle body in the bot's status colour, and its own face (eyes,
// mouth, an extra; faces.js, from blobs/build.py). Queens wear a crown. Drawn from plain elements,
// so the colour is live: blue working, red-orange waiting on you, red error, amber paused, green
// done, grey stopped.
import { div, image } from "gpui-kit";
import { MOCHI_NAMES } from "./faces.js";
import { O } from "./look.js";
import { FACES } from "./faces.js";

export const STATUS_COLOR = {
  working: "#5b9cf6", waiting: "#f06445", error: "#ef4444", paused: "#f5b83d", done: "#3fbf74", idle: "#9aa0aa", off: "#4b4f57",
};
const INK = "#16181d";
const DEFAULT = { eyes: "round", mouth: "smile", extra: "none", crown: false };
const MOCHI = new Set(MOCHI_NAMES);

// A piece at (x, y, w, h) in body units (the body is 100 x 100).
const at = (u, x, y, w, h) => div().absolute().left(u(x)).top(u(y)).w(u(w)).h(u(h));

function eyes(u, kind, off) {
  const L = 30, R = 58, Y = off ? 44 : 38;
  if (off || kind === "sleepy") return [at(u, L - 2, Y + 4, 16, 4).rounded_full().bg(INK), at(u, R - 2, Y + 4, 16, 4).rounded_full().bg(INK)];
  if (kind === "happy") return [at(u, L - 2, Y, 16, 10).rounded_t(u(8)).border_t(u(4)).border_color(INK), at(u, R - 2, Y, 16, 10).rounded_t(u(8)).border_t(u(4)).border_color(INK)];
  if (kind === "dot") return [at(u, L + 3, Y + 2, 7, 7).rounded_full().bg(INK), at(u, R + 3, Y + 2, 7, 7).rounded_full().bg(INK)];
  const big = kind === "big" || kind === "wide";
  const w = big ? 18 : 14, h = kind === "wide" ? 20 : big ? 18 : 14;
  const one = (x, closed) => closed
    ? at(u, x - 2, Y + 5, 16, 4).rounded_full().bg(INK)
    : at(u, x - (w - 14) / 2, Y - (h - 14) / 2, w, h).rounded_full().bg("#ffffff")
        .child(at(u, w / 2 - 3, h / 2 - 3, 7, 8).rounded_full().bg(INK));
  const out = [one(L, false), one(R, kind === "wink")];
  if (kind === "glasses") out.push(at(u, L - 5, Y - 5, 24, 24).rounded_full().border(u(3)).border_color(INK),
    at(u, R - 5, Y - 5, 24, 24).rounded_full().border(u(3)).border_color(INK), at(u, L + 19, Y + 6, 15, 3).bg(INK));
  return out;
}

function mouth(u, kind, off) {
  const X = 42, Y = 64;
  if (off || kind === "flat") return [at(u, X, Y + 2, 16, 3).rounded_full().bg(INK)];
  switch (kind) {
    case "o": return [at(u, X + 3, Y - 1, 10, 10).rounded_full().bg(INK)];
    case "grin": return [at(u, X - 4, Y, 24, 10).rounded_b(u(12)).bg(INK)];
    case "teeth": return [at(u, X - 4, Y, 24, 10).rounded_b(u(12)).bg(INK).child(at(u, 4, 0, 16, 4).bg("#ffffff"))];
    case "tongue": return [at(u, X - 2, Y, 20, 10).rounded_b(u(10)).bg(INK).child(at(u, 6, 5, 9, 5).rounded_full().bg("#f472b6"))];
    case "smirk": return [at(u, X + 2, Y - 2, 18, 8).rounded_b(u(9)).border_b(u(3)).border_color(INK)];
    default: return [at(u, X - 2, Y - 3, 20, 10).rounded_b(u(10)).border_b(u(4)).border_color(INK)];
  }
}

function extra(u, kind) {
  switch (kind) {
    case "blush": return [at(u, 18, 54, 12, 6).rounded_full().bg("#ff8fab88"), at(u, 70, 54, 12, 6).rounded_full().bg("#ff8fab88")];
    case "brows": return [at(u, 27, 26, 18, 4).rounded_full().bg(INK), at(u, 55, 26, 18, 4).rounded_full().bg(INK)];
    case "freckles": return [[22, 56], [28, 60], [72, 56], [66, 60]].map(([x, y]) => at(u, x, y, 3, 3).rounded_full().bg("#00000055"));
    case "antenna": return [at(u, 48, -10, 4, 14).bg(INK), at(u, 44, -16, 12, 12).rounded_full().bg("#facc15")];
    case "sparkle": return [at(u, 76, 12, 10, 10).rounded(u(2)).bg("#ffffffcc")];
    case "bandage": return [at(u, 64, 18, 22, 7).rounded(u(3)).bg("#f5deb3")];
    case "monocle": return [at(u, 53, 33, 24, 24).rounded_full().border(u(2)).border_color("#facc15")];
    default: return [];
  }
}

/** A character as Mochi (Coucou's character, rendered by its own code into mochi/: private use only),
 *  `size` px, its body in the colour of `status` (a STATUS_COLOR key); each character has its own
 *  outfit, pose and eyes (blobs/mochi.json). Characters not rendered yet fall back to the drawn blob. */
export function blob(name, status = "working", size = 22) {
  const key = String(name ?? "").replace(/ \d+$/, "");
  if (MOCHI.has(key)) {
    // The body is the character's job colour; its eyes show the status: wide waiting on Dylan,
    // closed (and greyed) when stopped, open otherwise.
    const state = status === "waiting" || status === "error" ? "waiting" : status === "off" ? "off" : "working";
    const file = `mods/pipeline-board/mochi/${key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${state}.png`;
    return image(file).w(size).h(size).flex_none();
  }
  return drawn(key, status, size);
}

function drawn(name, status, size) {
  const f = FACES[name] ?? DEFAULT;
  const u = (n) => (n * size) / 100;
  const off = status === "off";
  const color = STATUS_COLOR[status] ?? STATUS_COLOR.working;
  return div().relative().size(size).flex_none()
    .child(at(u, 6, 8, 88, 88).rounded(u(36)).bg(color)
      .child(at(u, 10, 6, 54, 22).rounded_full().bg("#ffffff2e")))   // a soft highlight
    .children(f.crown ? [at(u, 26, -12, 48, 18).rounded_t(u(4)).bg("#f2b33d"), at(u, 30, -18, 8, 10).rounded_full().bg("#f2b33d"),
      at(u, 46, -20, 8, 10).rounded_full().bg("#f2b33d"), at(u, 62, -18, 8, 10).rounded_full().bg("#f2b33d")] : [])
    .children(extra(u, f.extra))
    .children(eyes(u, f.eyes, off))
    .children(mouth(u, f.mouth, off));
}

/** An agent's status from what the board knows: waiting on Dylan, stuck, paused, stopped, working. */
export function statusOf({ running = true, waiting = false, status = null, stage = null } = {}) {
  if (!running) return "off";
  if (waiting || status === "blocked") return "waiting";
  if (status === "error") return "error";
  if (stage === "paused") return "paused";
  if (stage === "released" || stage === "in-app-release") return "done";
  return "working";
}
