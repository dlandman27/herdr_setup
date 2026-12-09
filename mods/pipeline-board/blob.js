// Hive's bot faces: each character's own look (a 32x32 pixel bust, a library icon picked for it or a
// PNG of your own; pixel/build.py writes them and pixel-names.js), else a robot in its job's colour.
// Each comes in three states: working, waiting on you (wide eyes, a "!"), stopped (greyed).
import { image } from "gpui-kit";
import { PIXEL_NAMES, ROBOT_KINDS, LIBRARY_IDS } from "./pixel-names.js";
export { LIBRARY_IDS };

export const STATUS_COLOR = {
  working: "#5b9cf6", waiting: "#f06445", error: "#ef4444", paused: "#f5b83d", done: "#3fbf74", idle: "#9aa0aa", off: "#4b4f57",
};
const PIXEL = new Set(PIXEL_NAMES);

/** A bot's face, `size` px square: `name`'s look in `status` (a STATUS_COLOR key), or a robot in `job`'s colour. */
export function blob(name, status = "working", size = 22, job = null) {
  const key = String(name ?? "").replace(/ \d+$/, "");
  const state = status === "waiting" || status === "error" ? "waiting" : status === "off" ? "off" : "working";
  // Its own look (a pixel bust, a library icon you picked or your own PNG: pixel/build.py), dressed in its
  // job's colour, wide-eyed with a "!" waiting on Dylan, greyed when stopped.
  if (PIXEL.has(key)) return image(`mods/pipeline-board/pixel/${slugOf(key)}-${state}.png`).w(size).h(size).flex_none();
  // Everyone else is a robot in their job's colour (steel with no job), its design picked by the name.
  const kind = [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % ROBOT_KINDS;
  return image(`mods/pipeline-board/pixel/bot/${ROBOT_JOBS.has(job) ? job : "none"}-${kind}-${state}.png`).w(size).h(size).flex_none();
}
/** A library icon (an id from LIBRARY_IDS, "animal:cat"), as picked for a chat. */
export function libFace(id, status = "working", size = 22) {
  const state = status === "waiting" || status === "error" ? "waiting" : status === "off" ? "off" : "working";
  return image(`mods/pipeline-board/pixel/lib/${String(id).replace(":", "-")}-${state}.png`).w(size).h(size).flex_none();
}
const slugOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const ROBOT_JOBS = new Set(["queen", "captain", "shepherd", "builder", "qa", "release", "monitor", "mobile", "scout", "assistant"]);

/** An agent's status from what the board knows: waiting on Dylan, stuck, paused, stopped, working. */
export function statusOf({ running = true, waiting = false, status = null, stage = null } = {}) {
  if (!running) return "off";
  if (waiting || status === "blocked") return "waiting";
  if (status === "error") return "error";
  if (stage === "paused") return "paused";
  if (stage === "released" || stage === "in-app-release") return "done";
  return "working";
}
