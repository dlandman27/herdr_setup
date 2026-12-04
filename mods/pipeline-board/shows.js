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
import { openLink } from "./links.js";

export const SHOWS = `${home()}/.claude/pipeline/shows`;

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};

export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// Only metadata goes in shared state; the panel reads the body from the file itself.
const META = ["id", "kind", "title", "agent", "session", "at", "url", "note"];

const valid = (r, name) => {
  if (!r || typeof r !== "object") return "not an object";
  if (typeof r.id !== "string" || !ID_RE.test(r.id) || r.id !== name.replace(/\.json$/, "")) return "id doesn't match the file name";
  if (typeof r.title !== "string" || !r.title) return "no title";
  if (typeof r.at !== "string" || Number.isNaN(new Date(r.at).getTime())) return "bad date";
  if (r.kind === "md") return typeof r.body === "string" ? null : "no body";
  if (r.kind === "url") return typeof r.url === "string" ? null : "no url";
  return "unknown kind";
};

export async function loadShows(view) {
  let names = [];
  try { names = (await fs.readdir(SHOWS)).filter((n) => n.endsWith(".json")); } catch {}
  const all = [];
  for (const n of names) {
    try {
      const r = JSON.parse(await fs.readFile(`${SHOWS}/${n}`, "utf8"));
      const bad = valid(r, n);
      if (bad) { console.log(`[shows] skipped ${n}: ${bad}`); continue; }
      all.push(Object.fromEntries(META.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])));
    } catch (e) { console.log(`[shows] skipped ${n}: ${e?.message ?? e}`); }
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
    // Ids already there at startup, and any shown since: only a new id takes over the panel.
    view.presentedShows = new Set(first.map((s) => s.id));
    cx.notify();
    for (;;) {
      try { await watchFolder(SHOWS); } catch (e) { console.log(`[shows] watcher stopped: ${e?.message ?? e}`); return; }
      const all = await loadShows(view);
      const fresh = all.filter((s) => !view.presentedShows.has(s.id));
      for (const s of fresh.slice().reverse()) { view.presentedShows.add(s.id); view.presentShow(s); }
      cx.notify();
    }
  });
}

const find = (id) => (shared("pipeline.shows") ?? []).find((s) => s.id === id);

const hostOf = (u) => { try { return new URL(u).host || u; } catch { return u; } };

// The body of a markdown show, read from its file once per version (id + time), never in render.
function bodyOf(view, s) {
  const key = `${s.id}@${s.at}`;
  const hit = view.showBodies?.get(key);
  if (hit !== undefined) return hit;
  if (view.showLoadKey !== key && view.renderCx) {
    view.showLoadKey = key;
    view.showTimer = view.renderCx.timer.after(0, (cx) => cx.spawn(async (cx) => {
      let text;
      try { text = JSON.parse(await fs.readFile(`${SHOWS}/${s.id}.json`, "utf8")).body; } catch (e) { text = null; }
      view.showBodies ??= new Map();
      if (view.showBodies.size > 20) view.showBodies.clear();
      view.showBodies.set(key, typeof text === "string" ? text : "Couldn't read this show.");
      cx.notify();
    }));
  }
  return null;
}

export function showPage(view, id, side) {
  const s = find(id);
  const recent = shared("pipeline.showRecent") === side;
  const list = (shared("pipeline.shows") ?? []).slice(0, 10);
  const menu = v_flex().p(8).gap(2).border_b(1).border_color(O.border).bg(O.card)
    .children(list.map((r) => h_flex().id(`shr-${r.id}`).h(36).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
      .when(r.id === id, (x) => x.bg(O.muted)).hover((st) => st.bg(O.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); setShared("pipeline.showRecent", null); setShared("pipeline.sideOp", { op: "open", side, view: { kind: "show", id: r.id, title: r.title }, at: Date.now() }); })
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(r.title))
      .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(r.at)))));
  const md = s?.kind === "md" ? bodyOf(view, s) : null;
  const body = !s ? div().p(16).text_size(T.base).text_color(O.mutedFg).child("This show was closed.")
    : s.kind === "url" ? v_flex().p(16).gap(12)
      .child(v_flex().p(16).gap(8).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.border)
        .child(div().text_size(T.lg).font_semibold().text_color(O.fg).child(s.title))
        .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(hostOf(s.url ?? "")))
        .when(Boolean(s.note), (el) => el.child(markdown(s.note, `shn-${s.id}`)))
        .child(h_flex().gap(8).pt(4)
          .when(/^https?:\/\//i.test(s.url ?? ""), (el) => el.child(ui.button(`sho-${s.id}`, "Open", { variant: "default", size: "xs", onClick: () => openLink(s.url) })))
          .child(ui.button(`shc-${s.id}`, "Copy link", { variant: "ghost", size: "xs", onClick: (cx) => cx.write_to_clipboard(s.url) }))))
    : md === null ? div().p(16).text_size(T.base).text_color(O.mutedFg).child("Loading…")
      : div().p(16).child(markdown(md, `shm-${s.id}`));
  return v_flex().id("show-pane").size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).text_color(O.fg)
    .when(recent, (el) => el.child(menu))
    .child(div().id("show-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}

export function showHead(view, id, side, close) {
  const s = find(id);
  return h_flex().size_full().pl(14).pr(6).gap(8).items_center().rounded_t(18).bg(NEUTRAL[900]).border_b(1).border_color(O.border)
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(T.md).font_semibold().text_color(O.fg).child(s?.title ?? "Show"))
      .when(Boolean(s), (el) => el.child(h_flex().gap(4).text_size(T.xs).text_color(O.mutedFg)
        .child(div().id("sh-agent")
          .when(Boolean(s.session), (a) => a.cursor_pointer().hover((st) => st.text_color(O.fg)))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (s.session) { openSession({ id: s.session, title: s.agent }); setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() }); } })
          .child(s.agent))
        .child(div().child(`· ${ago(s.at)}`)))))
    .child(ui.button("sh-recent", "Recent ▾", { variant: "ghost", size: "xs", onClick: () => setShared("pipeline.showRecent", shared("pipeline.showRecent") === side ? null : side) }))
    .child(div().id("sh-close").size(28).flex_none().rounded_full().flex().items_center().justify_center().text_color(O.mutedFg).cursor_pointer()
      .hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); close(); })
      .child(svg("mods/workspace-chrome/x.svg").size(14)));
}
