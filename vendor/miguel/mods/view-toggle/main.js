// The Dashboard / Board switch in the status bar: picks the work-stack child, the dashboard
// (tabs and terminals) or the pipeline board. It owns the `toggle` key command because it's
// always shown; the board only gets commands while it's up.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, nextCommand, run, theme } from "herdr";

const STACK = "work-stack";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const showing = () => (find(layout(), STACK)?.active === "board" ? "board" : "dash");
const show = (child) => run("layout.select", { stack: STACK, child });

export default class ViewToggle extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "toggle") show(showing() === "board" ? "dash" : "board");
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const on = showing();
    // Mouse down, not on_click, as claude-chat's toggle does: a press's click can go missing.
    const cell = (side, icon, label) => h_flex().id(`view-${side}`).w(28).h(20).flex_none().items_center().justify_center().rounded(10)
      .tooltip(`${label} (ctrl-shift-o)`)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); show(side); })
      .child(svg(icon).size(12).text_color(on === side ? t.background : t.muted));
    return h_flex().size_full().items_center().justify_end().pr(8).bg(t.chrome).border_t(1).border_color(t.border)
      .child(h_flex().p(2).h(24).flex_none().items_center().rounded(12).relative().bg(t.surface).border(1).border_color(t.border)
        .child(div().absolute().top(2).h(20).w(28).rounded(10).bg(t.solid ?? t.foreground)
          .left(on === "board" ? 30 : 2).spring("left", { response: 240, damping: 0.86 }))
        .child(cell("dash", "mods/workspace-chrome/terminal.svg", "Dashboard"))
        .child(cell("board", "mods/view-toggle/board.svg", "Pipeline board")));
  }
}
