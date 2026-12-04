// The right panel's Code tab (hive look PATH:N-M): the file as it is on disk, line numbers, the lines an
// agent is pointing at on a gold band, scrolled near the top third. Mixed into PipelineBoard.
import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { props } from "herdr";
import { readFile } from "fs/promises";
import { O, T, MONO, N as NEUTRAL } from "./look.js";

const WINDOW = 2000; // lines shown of a long file, round the range
const LONG = 5000;

export const codeTabMethods = {
  codePage(cx) {
    const { path, from = 1, to = from, n } = props() ?? {};
    // Read again for each look (n), so edits since show.
    if (this.codeFor !== `${path}|${n}`) {
      this.codeFor = `${path}|${n}`;
      this.codeLines = null;
      this.codeErr = null;
      this.codeScroll ??= ScrollHandle.new();
      cx.spawn(async (cx) => {
        try { this.codeLines = (await readFile(path, "utf8")).split("\n"); } catch (e) { this.codeErr = String(e?.message ?? e); }
        this.codeScrolled = false;
        cx.notify();
      });
    }
    const lines = this.codeLines;
    const head = div().flex_none().px(14).py(8).border_b(1).border_color(O.border).truncate().text_size(T.xs).font_family(MONO).text_color(O.mutedFg)
      .child(`${path}  ${from}${to !== from ? `–${to}` : ""}`);
    if (!lines) return v_flex().size_full().bg(NEUTRAL[900]).rounded_b(18).child(head)
      .child(div().p(16).text_size(T.sm).text_color(O.mutedFg).child(this.codeErr ? `Couldn't read it: ${this.codeErr}` : "Loading…"));
    const lo = lines.length > LONG ? Math.max(1, from - WINDOW / 2) : 1;
    const hi = lines.length > LONG ? Math.min(lines.length, lo + WINDOW - 1) : lines.length;
    const width = String(hi).length * 8 + 16;
    const rows = [];
    for (let i = lo; i <= hi; i++) {
      const on = i >= from && i <= to;
      rows.push(h_flex().id(`cl-${i}`).flex_none().min_h(20).items_start()
        .when(on, (el) => el.bg(O.gold + "26").border_l(2).border_color(O.gold))
        .when(!on, (el) => el.border_l(2).border_color("#00000000"))
        .child(div().flex_none().w(width).pr(12).text_right().text_color(on ? O.gold : O.passive).child(String(i)))
        .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(O.fg)
          .child(lines[i - 1].replace(/\t/g, "    ").replace(/ /g, " ") || " ")));
    }
    // Once per look: the range's first line near the top third.
    if (!this.codeScrolled) { this.codeScrolled = true; this.codeScroll.scroll_to_item(Math.max(0, from - lo - 8)); }
    return v_flex().size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).child(head)
      .child(v_flex().id("code-lines").flex_1().min_h(0).py(6).overflow_y_scrollbar().track_scroll(this.codeScroll)
        .font_family(MONO).text_size(T.sm).children(rows));
  },
};
