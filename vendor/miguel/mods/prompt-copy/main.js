// Copies what you've typed at a Claude Code prompt to the clipboard, without the mouse.
//
// Herdr can copy a terminal's *selection*, and nothing makes a selection from the keyboard, so there is no way to
// lift an unsent prompt out of the TUI by hand. This reads the terminal's screen instead and takes the prompt rows
// off it.
//
// A key reaches a mod only through `<mod>.<command>`, delivered to SHOWN copies, so this needs a block in the
// layout to be alive. It draws a small button, which doubles as the click-to-copy affordance.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, exec, focused, hc, nextCommand, readTextFile, theme, writeTextFile } from "herdr";

// Claude Code draws the prompt between the last two rules, the first row starting with ❯ and later rows indented by
// two. Verified against a live 2.1.319 screen. Same shape claude-chat's send.js reads, kept here so this mod stands alone.
const RULE = /^─{20,}/;
const PROMPT = /^❯[  ]?/;
const FLASH_MS = 1400;
const NOTE = { copied: "Copied", cut: "Cut", empty: "Nothing typed", failed: "Couldn't read", kept: "Copied, not cleared" };
const POLL_MS = 40;
const pause = (ms) => exec("sleep", [String(ms / 1000)]);

export function promptBody(screen) {
  const lines = String(screen ?? "").split("\n");
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []));
  if (rules.length < 2) return null;
  const rows = lines.slice(rules.at(-2) + 1, rules.at(-1));
  if (!PROMPT.test(rows[0] ?? "")) return null;
  const clean = rows.map((row, i) => (i ? row.replace(/^[  ]{1,2}/, "") : row.replace(PROMPT, "")).trimEnd());
  return clean.join("\n").trim();
}

export default class PromptCopy extends View {
  init(_props, cx) {
    this.note = null;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "copy") this.copy(cx);
        if (command === "cut") this.cut(cx);
      }
    });
  }

  flash(note, cx) {
    this.note = note;
    cx.notify();
    cx.timer.after(FLASH_MS, (cx) => { if (this.note === note) { this.note = null; cx.notify(); } });
  }

  // The text goes to a file and `pbcopy` reads that file, so no prompt text is ever part of a shell command.
  copy(cx) {
    cx.spawn(async (cx) => { await this.copyFrom(focused()?.terminal, cx); });
  }

  // Copies, then clears the prompt. The clear goes through macOS (System Events) as real keystrokes, which reach the
  // terminal as the person's own typing and land at once. `hc keys` would hold them until nobody has typed in the
  // terminal for ~3s (its quiet rule), so it's only the fallback for when Herdr lacks Accessibility permission.
  cut(cx) {
    cx.spawn(async (cx) => {
      const terminal = focused()?.terminal;
      const text = await this.copyFrom(terminal, cx);
      if (!text) return;
      const presses = Math.min(text.split("\n").length * 2 + 2, 200);
      if (await this.clearBySystemKeys(presses) && await this.cleared(terminal, text)) return this.flash("cut", cx);
      this.flash(await this.clearByHc(terminal, text) ? "cut" : "kept", cx);
    });
  }

  // Ctrl+E (key code 14) puts the cursor at the end of its row; each Ctrl+U (32) clears a row and the next its line break.
  async clearBySystemKeys(presses) {
    const script = `tell application "System Events"
key code 14 using control down
repeat ${presses} times
key code 32 using control down
end repeat
end tell`;
    const r = await exec("osascript", ["-e", script], { timeout: 3000 }).catch(() => null);
    return r?.code === 0;
  }

  // A cleared prompt shows a placeholder (`Try "…"`), so "cleared" means nothing of the cut text is left.
  async cleared(terminal, text) {
    await pause(POLL_MS);
    const read = await hc(["read", terminal]).catch(() => null);
    const left = read?.code === 0 ? promptBody(read.stdout) : text;
    return !left || !text.includes(left);
  }

  // hc presses keys ~33ms apart, so it presses a few, re-reads, and doubles the batch while text is left.
  async clearByHc(terminal, text) {
    const budget = text.split("\n").length * 2 + 8;
    for (let batch = 2, sent = 0; sent < budget; sent += batch, batch *= 2) {
      await hc(["keys", terminal, ...(sent ? [] : ["ctrl+e"]), ...Array(batch).fill("ctrl+u")]).catch(() => null);
      if (await this.cleared(terminal, text)) return true;
    }
    return false;
  }

  // Answers the copied text, or null.
  async copyFrom(terminal, cx) {
    if (!terminal) return this.flash("failed", cx), null;
    const read = await hc(["read", terminal]).catch(() => null);
    const text = read?.code === 0 ? promptBody(read.stdout) : null;
    if (!text) return this.flash(read?.code === 0 ? "empty" : "failed", cx), null;
    const path = `${appHome()}/.prompt-copy.txt`;
    // writeTextFile is a compare-and-swap: its third argument is the content it expects to find, and it rejects on a
    // stale snapshot. Passing what's there now makes a replace work; omitting it only ever succeeds on a new file.
    const prev = await readTextFile(path).catch(() => null);
    try { await writeTextFile(path, text, prev); } catch { return this.flash("failed", cx), null; }
    const done = await exec("sh", ["-c", 'pbcopy < "$1"', "sh", path]).catch(() => null);
    this.flash(done?.code === 0 ? "copied" : "failed", cx);
    return done?.code === 0 ? text : null;
  }

  render(cx) {
    const t = theme();
    const lit = this.note === "copied" || this.note === "cut";
    return h_flex().size_full().items_center().justify_center().child(
      div().id("prompt-copy").px(7).py(3).rounded(6).text_size(11.5).flex_none()
        .text_color(lit ? t.done : t.muted)
        .hover((e) => e.bg(t.hover).text_color(t.foreground))
        .tooltip("Copy the typed prompt (cmd-shift-c), cut it (cmd-shift-x)")
        .on_click((_e, cx) => this.copy(cx))
        .child(this.note ? NOTE[this.note] : "Copy"));
  }
}
