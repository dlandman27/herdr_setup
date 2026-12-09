// One look for the lists under a place in the nav (Chats, Reviews, My issues): a top block (a search
// box with one action beside it, then filter pills), folding section headings, rows of one height (two
// when a row has a second line), a soft white box for the selected row (no squiggle: Dylan wanted the
// nav's selection plain), and the same notes for loading, empty and errors.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { O, T, R, MONO } from "./look.js";
import * as ui from "./ui.js";

export const ROW_H = 36, ROW2_H = 48;

// The keyboard's walk through the nav (main.js sets the hook while the nav draws): each row passes its
// id and what Enter does; the hook records it in order and rings the one the keys are on.
let kbHook = null;
export const setNavKb = (fn) => { kbHook = fn; };
export const navKb = (id, go, el) => (kbHook && go ? kbHook(id, go, el) : el);

// The search box: an icon, the field, × to clear it; `action` (a navAction) sits beside it.
export function navSearch(id, state, { action = null } = {}) {
  const box = h_flex().id(id).flex_1().min_w(0).h(36).px(10).gap(8).items_center().rounded(R.md).bg(O.fg + "0d").border(1).border_color(O.cardEdge)
    .on_key_up((_e, cx) => cx.notify())
    .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(O.mutedFg))
    .child(state ? Input.new(state).flex_1().h_full().text_size(T.sm).text_color(O.fg) : div().flex_1())
    .when(Boolean(state?.value?.()), (el) => el.child(div().id(`${id}-clear`).size(20).flex_none().rounded_full().flex().items_center().justify_center()
      .cursor_pointer().text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
      .on_click((_e, cx) => { state.set_value?.(""); cx.notify(); })
      .child(svg("mods/workspace-chrome/x.svg").size(11))));
  return h_flex().w_full().gap(8).items_center().child(box).when(Boolean(action), (el) => el.child(action));
}

// A square button beside the search box, the box's size and look (refresh, a menu…).
export const navAction = (id, icon, tip, onClick, { busy = false } = {}) => div().id(id).size(36).flex_none().rounded(R.md)
  .bg(O.fg + "0d").border(1).border_color(O.cardEdge).flex().items_center().justify_center().cursor_pointer()
  .hover((st) => st.bg(O.hover)).tooltip(tip).on_click((_e, cx) => onClick(cx))
  .child(svg(`mods/${icon}.svg`).size(14).text_color(busy ? O.validating : O.mutedFg));

// Filter pills (scroll sideways when they don't fit).
export const navTabs = (id, items, sel, onPick) => div().id(`${id}-scroll`).w_full().min_w(0).overflow_x_scroll()
  .child(ui.tabs(id, items, sel, onPick, { size: "xs" }).flex_none());

// The top block: the search row, then the pills; a line under it.
export const navTop = (search, filters = null) => v_flex().flex_none().p(10).gap(10).border_b(1).border_color(O.border)
  .child(search).when(Boolean(filters), (el) => el.child(filters));

// The scrolling list under it.
export const navList = (id) => v_flex().id(id).flex_1().min_h(0).p(6).gap(2).overflow_y_scrollbar();

// A section heading: a chevron that folds it (when `onToggle`), its name in small caps, its count.
export const navHeading = (id, label, n, { shut = false, onToggle = null } = {}) => h_flex().id(id).flex_none().px(10).pt(10).pb(4).gap(6)
  .items_center().rounded(R.md)
  .when(Boolean(onToggle), (el) => el.cursor_pointer().hover((st) => st.bg(O.hover)).on_click((_e, cx) => { onToggle(cx); cx.notify(); })
    .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(12).flex_none().text_color(O.passive)))
  .child(ui.label(String(label).toUpperCase()))
  .when(n != null, (el) => el.child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(n))));

// A row: `lead` in a 22px slot, then what the caller adds. Selected: a soft white box; hover otherwise.
// `go`: what Enter does when the keyboard is on it (the same as its click).
export const navRow = (id, { on = false, two = false, lead = null, go = null } = {}) => navKb(id, go, h_flex().id(id).relative().flex_none().h(two ? ROW2_H : ROW_H)
  .overflow_hidden().pl(8).pr(6).gap(10).items_center().rounded(R.md).cursor_pointer()
  .when(on, (el) => el.bg(O.fg + "1f"))
  .when(!on, (el) => el.hover((st) => st.bg(O.hover)))
  .when(Boolean(lead), (el) => el.child(div().w(22).flex_none().flex().items_center().justify_center().child(lead))));

// A row's title (bright when selected or `bright`), and the small grey words at its end (a time, an ID).
export const navTitle = (text, { on = false, bright = false } = {}) => div().flex_1().min_w(0).truncate().text_size(T.sm).font_medium()
  .text_color(on || bright ? O.fg : O.fg + "cc").child(text);
export const navMeta = (text, { mono = false } = {}) => div().flex_none().text_size(T.xs).text_color(O.passive)
  .when(mono, (el) => el.font_family(MONO)).child(text);

// Loading, empty or an error (red).
export const navNote = (text, { error = false } = {}) => div().px(10).py(12).text_size(T.sm).text_color(error ? O.failed : O.mutedFg).child(text);
