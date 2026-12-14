// shadcn/ui's components (ui.shadcn.com), built on Herdr's unstyled gpui-base parts the way shadcn
// builds on Radix: the part gives the behaviour and the accessibility, this file gives the look.
// Sizes follow shadcn's: radius 10 (cards 12), controls 32px (sm 28, xs 24), text-sm 13.5, text-xs 12.
import { div } from "gpui-kit";
import { h_flex, v_flex, Button, Tabs, Tab, Progress, ProgressTrack, ProgressIndicator } from "gpui-base";
import { O, T, R, MONO } from "./look.js";

const HEIGHT = { xs: 24, sm: 28, md: 32 };
const PAD = { xs: 8, sm: 10, md: 12 };
const TEXT = { xs: T.sm, sm: T.sm, md: T.base };

// Button: default (light), secondary, outline, ghost, destructive. Without onClick it's disabled
// and shows why in its tooltip.
export function button(id, label, { variant = "secondary", size = "sm", onClick = null, why = null, children = null } = {}) {
  const look = {
    default: { bg: O.primary, fg: O.primaryFg, border: O.primary, hover: "#d4d4d4" },
    secondary: { bg: O.muted, fg: O.fg, border: O.muted, hover: "#2f2f2f" },
    outline: { bg: O.bg, fg: O.fg, border: O.input, hover: O.muted },
    ghost: { bg: null, fg: O.fg, border: null, hover: O.muted },
    gold: { bg: O.gold, fg: O.goldFg, border: O.gold, hover: O.goldHover },
    destructive: { bg: "#ff646733", fg: O.failed, border: "#ff646766", hover: "#ff64674d" },
  }[variant] ?? {};
  return pageKb(id, onClick, Button.new(id).flex_none().h(HEIGHT[size]).px(PAD[size] + 2).rounded_full().flex().items_center().justify_center().gap(6)
    .text_size(TEXT[size]).font_medium().text_color(look.fg)
    .when(Boolean(look.bg), (el) => el.bg(look.bg))
    .when(Boolean(look.border), (el) => el.border(1).border_color(look.border))
    .disabled(!onClick)
    .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(look.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .when(!onClick, (el) => el.opacity(0.5).when(Boolean(why), (el) => el.tooltip(why)))
    .when(Boolean(children), (el) => el.children(children))
    .child(label));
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
  return div().flex_none().h(20).px(7).rounded(R.sm).flex().items_center().text_size(T.xs).font_medium().border(1)
    .border_color(look[2]).text_color(look[1]).when(Boolean(look[0]), (el) => el.bg(look[0]))
    .child(text);
}

// Card, as Coucou draws them: a near-black surface, 20px corners, a hairline edge, and optionally a
// faint wash of colour (`wash`: a hex colour, e.g. a job's or a status's) blended into the surface,
// with a slightly stronger edge in that colour. (A painted gradient layer here ignores the rounded
// corners, so the wash is a blend.)
const mix = (a, b, t) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};
export function card(id, { wash = null } = {}) {
  return v_flex().id(id).rounded(R.card).border(1).bg(wash ? mix(O.card, wash.slice(0, 7), 0.07) : O.card)
    .border_color(wash ? `${wash.slice(0, 7)}33` : O.cardEdge);
}
export const cardTitle = (text) => div().text_size(T.md).font_semibold().line_height(1.25).text_color(O.fg).child(text);
export const cardDescription = (text) => div().text_size(T.base).line_height(1.45).text_color(O.mutedFg).child(text);
export const label = (text) => div().text_size(T.xs).font_medium().text_color(O.mutedFg).child(text);

// The keyboard's walk through the page (main.js sets the hook while the page draws): tabs, buttons and
// rows that pass what Enter does are recorded in the order drawn, and the one the keys are on is ringed.
let pageHook = null;
export const setPageKb = (fn) => { pageHook = fn; };
export const pageKb = (id, go, el) => (pageHook && go ? pageHook(id, go, el) : el);

// Tabs list: a muted rail, the picked tab raised. items: [[value, text, {dot}]]
export function tabs(id, items, selected, onPick, { size = "sm" } = {}) {
  return Tabs.new(id).flex().items_center().gap(4).h(HEIGHT[size] + 6)
    .children(items.map(([value, text, extra = {}], i) => pageKb(`${id}-${i}`, (cx) => onPick(value, cx), Tab.new(`${id}-${i}`).selected(selected === value)
      .h(HEIGHT[size]).flex_none().px(PAD[size] + 2).rounded_full().flex().items_center().gap(6).text_size(TEXT[size]).font_medium().cursor_pointer()
      // Selected: a lighter pill with a faint outline and bolder words (O.pill alone vanished on a card).
      .when(selected === value, (el) => el.bg(O.fg + "24").border(1).border_color(O.fg + "33").text_color(O.fg).font_semibold())
      .when(selected !== value, (el) => el.border(1).border_color("#00000000").text_color(O.mutedFg).hover((s) => s.bg(O.fg + "0f").text_color(O.fg)))
      .on_click((_e, cx) => { onPick(value, cx); })
      .when(Boolean(extra.dot), (el) => el.child(div().size(6).rounded_full().bg(extra.dot)))
      .child(text)
      // A count after the label, as a small badge (red when `alert`).
      .when(Boolean(extra.count), (el) => el.child(div().flex_none().min_w(18).h(18).px(5).rounded_full().flex().items_center().justify_center()
        .bg(extra.alert ? O.needs : O.fg + "14").text_size(T.xs).font_semibold().text_color(extra.alert ? "#ffffff" : O.mutedFg).child(String(extra.count)))))));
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

// Meta: the mono line of IDs and facts under a title (PLAT-1099 · M1 · service).
export const meta = (text) => div().min_w(0).truncate().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(text);

// A status dot.
export const dot = (color, size = 6) => div().size(size).flex_none().rounded_full().bg(color);

// Empty state: a card with a title, a line, and an optional action.
export function emptyState(id, title, description = null, action = null) {
  return card(id).p(24).items_center().gap(8).child(cardTitle(title))
    .when(Boolean(description), (el) => el.child(cardDescription(description)))
    .when(Boolean(action), (el) => el.child(action));
}

// A row in a list inside a card: fixed height, hover wash, divider above all but the first.
export const row = (id, i = 0, h = 36) => h_flex().id(id).w_full().h(h).px(6).gap(10).items_center().rounded(R.sm)
  .when(i > 0, (el) => el.border_t(1).border_color(O.border)).hover((s) => s.bg(O.hover));

// A face (queen, bee) on a round tile.
// A character's face at `size`: no tile behind it (its colour is its status).
export const avatar = (face, size = 28) => div().size(size).flex_none().flex().items_center().justify_center().child(face);

// A text box's focus ring: a white edge that fades in while you type in it and out when you leave (a border
// colour can't animate; a ring drawn on the box's own edge can: inside it, as boxes clip what spills out). Put it in the box (made relative), with the
// box's corner radius. It listens to the box's own focus and blur (once per box; listeners add up, so the
// box's other ones keep working).
// (Listening has to start when the box is made, not while drawing: remote.js's patch calls trackFocus on
// every InputState / TextareaState as it's made.)
// (Kept on globalThis: the ticket view, a separate module, reads the same map.)
const RING_ON = (globalThis.__hiveRing ??= new WeakMap());
export function trackFocus(state) {
  if (!state || RING_ON.has(state)) return state;
  RING_ON.set(state, false);
  try {
    state.on("focus", (_e, cx) => { RING_ON.set(state, true); cx.notify(); });
    state.on("blur", (_e, cx) => { RING_ON.set(state, false); cx.notify(); });
  } catch {}
  return state;
}
export function focusRing(state, r = R.md) {
  return div().absolute().top(0).left(0).right(0).bottom(0).rounded(r).border(1).border_color(O.fg + "66")
    .opacity(RING_ON.get(state) ? 1 : 0).transition("opacity", { duration: 220, easing: "ease-out" });
}

// An accordion's insides, animated: opening, its rows fade in and drop 6px into place; shutting, they fade
// out and rise, then go. Pass the rows whether it's open or not (shutting still draws them while they fade).
// `view` keeps each one's state (view.acc) and draws again when a step is due.
export function accordion(view, key, open, kids, { gap = 2 } = {}) {
  view.acc ??= {}; view.accT ??= {};
  let s = view.acc[key];
  if (!s) s = view.acc[key] = { open, on: open, gone: !open };
  if (s.open !== open) {
    s.open = open;
    if (open) {
      s.gone = false; s.on = false;
      view.accT[key] = view.renderCx?.timer.after(16, (cx) => { if (view.acc[key]?.open) { view.acc[key].on = true; cx.notify(); } });
    } else {
      s.on = false;
      view.accT[key] = view.renderCx?.timer.after(200, (cx) => { if (!view.acc[key]?.open) { view.acc[key].gone = true; cx.notify(); } });
    }
  }
  if (!open && s.gone) return null;
  return v_flex().id(`acc-${key}`).relative().w_full().gap(gap).opacity(s.on ? 1 : 0).top(s.on ? 0 : -6)
    .transition("opacity", { duration: 180, easing: "ease-out" }).transition("top", { duration: 220, easing: "ease-out" })
    .children(kids);
}
