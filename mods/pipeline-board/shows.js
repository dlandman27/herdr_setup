// Shows: what agents put in Hive with `hive show` (~/.claude/pipeline/shows/<id>.json). The main board
// watches the folder and opens the newest in the right panel; this draws it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, watchFolder, setShared, shared } from "herdr";
import * as fs from "fs/promises";
import { O, T, R, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { markdown } from "./md.js";
import { openSession } from "./sessions.js";

export const SHOWS = `${home()}/.claude/pipeline/shows`;

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};

export async function loadShows(view) {
  let names = [];
  try { names = (await fs.readdir(SHOWS)).filter((n) => n.endsWith(".json")); } catch {}
  const all = [];
  for (const n of names) {
    try { all.push(JSON.parse(await fs.readFile(`${SHOWS}/${n}`, "utf8"))); }
    catch (e) { console.log(`[shows] skipped ${n}: ${e?.message ?? e}`); }
  }
  all.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  view.shows = all;
  // Panels in other copies read the shows from shared state.
  setShared("pipeline.shows", all.slice(0, 30));
  return all;
}

export function watchShows(view, cx) {
  cx.spawn(async (cx) => {
    try { await fs.mkdir(SHOWS, { recursive: true }); } catch {}
    const first = await loadShows(view);
    view.showSeen = first[0]?.at ?? "";
    cx.notify();
    for (;;) {
      try { await watchFolder(SHOWS); } catch { return; }
      const all = await loadShows(view);
      const top = all[0];
      if (top && String(top.at) > String(view.showSeen ?? "")) { view.showSeen = top.at; view.presentShow(top); }
      cx.notify();
    }
  });
}

const find = (id) => (shared("pipeline.shows") ?? []).find((s) => s.id === id);

export function showPage(view, id) {
  const s = find(id);
  const body = !s ? div().p(16).text_size(T.base).text_color(O.mutedFg).child("This show was closed.")
    : s.kind === "url" ? v_flex().p(16).gap(12)
      .child(v_flex().p(16).gap(8).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.border)
        .child(div().text_size(T.lg).font_semibold().text_color(O.fg).child(s.title))
        .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(s.url))
        .when(Boolean(s.note), (el) => el.child(markdown(s.note, `shn-${s.id}`)))
        .child(h_flex().gap(8).pt(4)
          .when(/^https?:\/\//i.test(s.url ?? ""), (el) => el.child(ui.button(`sho-${s.id}`, "Open in browser", { variant: "default", size: "xs", onClick: (cx) => cx.open_url(s.url) })))
          .child(ui.button(`shc-${s.id}`, "Copy link", { variant: "ghost", size: "xs", onClick: (cx) => cx.write_to_clipboard(s.url) }))))
    : div().p(16).child(markdown(s.body, `shm-${s.id}`));
  return v_flex().id("show-pane").size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).text_color(O.fg)
    .child(div().id("show-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}

export function showHead(view, id, side, close) {
  const s = find(id);
  const recent = (shared("pipeline.shows") ?? []).slice(0, 10);
  const open = view.showMenu === side;
  return h_flex().size_full().relative().pl(14).pr(6).gap(8).items_center().rounded_t(18).bg(NEUTRAL[900]).border_b(1).border_color(O.border)
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(T.md).font_semibold().text_color(O.fg).child(s?.title ?? "Show"))
      .when(Boolean(s), (el) => el.child(h_flex().gap(4).text_size(T.xs).text_color(O.mutedFg)
        .child(div().id("sh-agent").cursor_pointer().hover((st) => st.text_color(O.fg))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (s.session) { openSession({ id: s.session, title: s.agent }); setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() }); } })
          .child(s.agent))
        .child(div().child(`· ${ago(s.at)}`)))))
    .child(ui.button("sh-recent", "Recent ▾", { variant: "ghost", size: "xs", onClick: (cx) => { view.showMenu = open ? null : side; cx.notify(); } }))
    .child(div().id("sh-close").size(28).flex_none().rounded_full().flex().items_center().justify_center().text_color(O.mutedFg).cursor_pointer()
      .hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); close(); })
      .child(svg("mods/workspace-chrome/x.svg").size(14)))
    .when(open, (el) => el.child(v_flex().id("sh-menu").absolute().top(44).right(6).w(300).p(6).gap(2).rounded(R.card).bg(O.card)
      .border(1).border_color(O.cardEdge).shadow_lg()
      .children(recent.map((r) => h_flex().id(`shr-${r.id}`).h(36).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
        .when(r.id === id, (x) => x.bg(O.muted)).hover((st) => st.bg(O.hover))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); view.showMenu = null; setShared("pipeline.sideOp", { op: "open", side, view: { kind: "show", id: r.id, title: r.title }, at: Date.now() }); })
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(r.title))
        .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(r.at)))))));
}
