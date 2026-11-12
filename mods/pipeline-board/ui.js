// shadcn/ui's components (ui.shadcn.com), built on Herdr's unstyled gpui-base parts the way shadcn
// builds on Radix: the part gives the behaviour and the accessibility, this file gives the look.
// Sizes follow shadcn's: radius 10 (cards 12), controls 32px (sm 28, xs 24), text-sm 13.5, text-xs 12.
import { div } from "gpui-kit";
import { h_flex, v_flex, Button, Tabs, Tab, Progress, ProgressTrack, ProgressIndicator } from "gpui-base";
import { O } from "./look.js";

const HEIGHT = { xs: 24, sm: 28, md: 32 };
const PAD = { xs: 8, sm: 10, md: 12 };
const TEXT = { xs: 11.5, sm: 12, md: 12.5 };

// Button: default (light), secondary, outline, ghost, destructive. Without onClick it's disabled
// and shows why in its tooltip.
export function button(id, label, { variant = "secondary", size = "sm", onClick = null, why = null, children = null } = {}) {
  const look = {
    default: { bg: O.primary, fg: O.primaryFg, border: O.primary, hover: "#d4d4d4" },
    secondary: { bg: O.muted, fg: O.fg, border: O.muted, hover: "#2f2f2f" },
    outline: { bg: O.bg, fg: O.fg, border: O.input, hover: O.muted },
    ghost: { bg: null, fg: O.fg, border: null, hover: O.muted },
    gold: { bg: "#f2b33d", fg: "#1a1206", border: "#f2b33d", hover: "#f7c562" },
    destructive: { bg: "#ff646733", fg: O.failed, border: "#ff646766", hover: "#ff64674d" },
  }[variant] ?? {};
  return Button.new(id).flex_none().h(HEIGHT[size]).px(PAD[size]).rounded(8).flex().items_center().justify_center().gap(6)
    .text_size(TEXT[size]).font_medium().text_color(look.fg)
    .when(Boolean(look.bg), (el) => el.bg(look.bg))
    .when(Boolean(look.border), (el) => el.border(1).border_color(look.border))
    .disabled(!onClick)
    .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(look.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .when(!onClick, (el) => el.opacity(0.5).when(Boolean(why), (el) => el.tooltip(why)))
    .when(Boolean(children), (el) => el.children(children))
    .child(label);
}

// Badge: default, secondary, outline, and the board's status tones (needs, warning, success, info).
export function badge(text, variant = "secondary") {
  const look = {
    default: [O.primary, O.primaryFg, O.primary],
    secondary: [O.muted, O.fg, O.muted],
    outline: [null, O.fg, O.input],
    needs: ["#f064452e", O.needs, "#f0644566"],
    warning: ["#facc152b", O.validating, "#facc1555"],
    success: ["#4ade802b", O.ready, "#4ade8055"],
    info: ["#60a5fa2b", O.working, "#60a5fa55"],
  }[variant] ?? [O.muted, O.fg, O.muted];
  return div().flex_none().h(20).px(7).rounded(6).flex().items_center().text_size(11).font_medium().border(1)
    .border_color(look[2]).text_color(look[1]).when(Boolean(look[0]), (el) => el.bg(look[0]))
    .child(text);
}

// Card: rounded-xl, hairline border, card surface. Header/title/description as shadcn names them.
export function card(id) {
  return v_flex().id(id).rounded(12).border(1).border_color(O.border).bg(O.card);
}
export const cardTitle = (text) => div().text_size(14).font_semibold().line_height(1.25).text_color(O.fg).child(text);
export const cardDescription = (text) => div().text_size(12.5).line_height(1.45).text_color(O.mutedFg).child(text);
export const label = (text) => div().text_size(11).font_medium().text_color(O.mutedFg).child(text);

// Tabs list: a muted rail, the picked tab raised. items: [[value, text, {dot}]]
export function tabs(id, items, selected, onPick, { size = "sm" } = {}) {
  return Tabs.new(id).flex().items_center().gap(2).p(3).h(HEIGHT[size] + 6).rounded(10).bg(O.muted)
    .children(items.map(([value, text, extra = {}], i) => Tab.new(`${id}-${i}`).selected(selected === value)
      .h(HEIGHT[size]).px(PAD[size]).rounded(7).flex().items_center().gap(6).text_size(TEXT[size]).font_medium().cursor_pointer()
      .when(selected === value, (el) => el.bg(O.bg).text_color(O.fg).border(1).border_color(O.input))
      .when(selected !== value, (el) => el.text_color(O.mutedFg).hover((s) => s.text_color(O.fg)))
      .on_click((_e, cx) => { onPick(value, cx); })
      .when(Boolean(extra.dot), (el) => el.child(div().size(6).rounded_full().bg(extra.dot)))
      .child(text)));
}

// Progress: a muted track and a filled indicator, announced as `pct`.
export function progress(id, pct, { color = O.primary, h = 6, track = O.muted } = {}) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return Progress.new(id).value(v).w_full()
    .child(ProgressTrack.new().w_full().h(h).rounded_full().bg(track).overflow_hidden()
      .child(ProgressIndicator.new().h_full().rounded_full().bg(color).w(`${v}%`)));
}

// Separator.
export const separator = () => div().w_full().h(1).flex_none().bg(O.border);
