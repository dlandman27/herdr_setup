// Home's Inbox: everything waiting on Dylan, from `desk` (pipeline/bin/desk): today's Slack PR review
// thread, Slack mentions and DMs, Linear notifications and bot questions. A list grouped Needs a reply /
// Review / FYI on the left; the open item in a reading pane on the right (the pane fills the page when
// the centre is narrow). Done / Snooze / the quick actions run `desk act`, then refresh.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, home, setShared, shared } from "herdr";
import { O, T, R, MONO, JOB_COLOR } from "./look.js";
import * as ui from "./ui.js";
import { markdown } from "./md.js";

export const DESK = `${home()}/.claude/pipeline/bin/desk`;
const NEUTRAL = { 950: "#0a0a0a", 900: "#171717", 800: "#262626", 700: "#404040" };
const HONEY = O.gold;

const SOURCES = [["", "All"], ["slack", "Slack"], ["prs", "PRs"], ["linear", "Linear"], ["bots", "Bots"]];
const GROUPS = [["reply", "Needs a reply"], ["review", "Review"], ["fyi", "FYI"]];
const GLYPH = { slack: ["#", "#e01e5a"], prs: ["PR", "#a78bfa"], linear: ["L", "#5e6ad2"], bots: ["◉", HONEY] };

function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Slack's <url|text>, <@U…> and <#C…|name> as plain text.
const plain = (s) => String(s ?? "").replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2").replace(/<(https?:[^>]+)>/g, "$1")
  .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1").replace(/<@[A-Z0-9]+>/g, "@someone").replace(/<!subteam\^[A-Z0-9]+>/g, "@team")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// Runs a desk action, then syncs that list again; errors show under the pane.
export function deskAct(view, args, cx) {
  view.deskBusy = args[0];
  view.deskError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["act", ...args]).catch((e) => ({ code: 1, stderr: String(e) }));
    view.deskBusy = null;
    if (r.code !== 0) view.deskError = (r.stderr || r.stdout || "failed").trim().split("\n").pop();
    await loadDesk(view);
    cx.notify();
  });
}

// Reads the visible items (desk list); `sync` asks every source first.
export async function loadDesk(view, sync = false) {
  if (sync) await exec(DESK, ["sync"]).catch(() => null);
  const r = await exec(DESK, ["list"]).catch(() => null);
  if (r?.code === 0) { try { view.desk = JSON.parse(r.stdout); setShared("pipeline.deskPrs", view.desk.items.filter((i) => i.source === "prs")); setShared("pipeline.deskCount", view.desk.items.length); } catch {} }
}

// The person when there's a picture (a PR's GitHub author), with the source as a small badge; else the source.
const face = (it, size = 22) => (it.meta?.avatar
  ? div().size(size).flex_none().relative()
    .child(image(it.meta.avatar).size(size).rounded(R.sm))
    .child(div().absolute().bottom(-3).right(-3).child(glyph(it.source, Math.round(size * 0.55))))
  : glyph(it.source, size));

const glyph = (source, size = 22) => {
  const [g, c] = GLYPH[source] ?? ["•", O.mutedFg];
  return div().size(size).flex_none().rounded(R.sm).bg(c + "26").flex().items_center().justify_center()
    .text_size(g.length > 1 ? 9 : 12).font_bold().text_color(c).child(g);
};

export function homeInbox(view, cx) {
  const data = view.desk ?? { items: [], sources: {} };
  const filter = shared("pipeline.deskFilter") ?? view.deskFilter ?? "";
  const items = data.items.filter((i) => !filter || i.source === filter);
  const sel = items.find((i) => i.id === view.deskSel) ?? null;
  const narrow = (view.mainSize?.width ?? 1200) < 900;

  const row = (it) => {
    const on = sel?.id === it.id, hover = view.deskHover === it.id;
    return h_flex().id(`dk-${it.id}`).relative().gap(10).items_start().px(10).py(9).rounded(R.md).cursor_pointer()
      .when(on, (el) => el.bg(O.muted)).when(!on, (el) => el.hover((st) => st.bg(NEUTRAL[800])))
      .on_hover((h, cx) => { if (h ? view.deskHover !== it.id : view.deskHover === it.id) { view.deskHover = h ? it.id : null; cx.notify(); } })
      .on_click((_e, cx) => { view.deskSel = it.id; cx.notify(); })
      .child(div().pt(1).child(face(it)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center().min_w(0)
          .when(it.urgent, (el) => el.child(ui.dot(O.needs, 6)))
          .child(div().flex_none().text_size(T.base).font_semibold().text_color(O.fg).child(it.meta?.author ?? it.who))
          .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(`· ${it.where}`))
          .child(div().flex_1())
          .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(it.at))))
        .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(plain(it.title || it.preview))))
      .when(hover, (el) => el.child(h_flex().absolute().top(6).right(8).gap(4)
        .child(ui.button(`dk-done-${it.id}`, "Done", { variant: "secondary", size: "xs", onClick: (cx) => deskAct(view, ["done", it.id], cx) }))
        .child(ui.button(`dk-1h-${it.id}`, "1h", { variant: "secondary", size: "xs",
          onClick: (cx) => deskAct(view, ["snooze", it.id, new Date(Date.now() + 3600e3).toISOString().slice(0, 19) + "Z"], cx) }))
        .child(ui.button(`dk-tm-${it.id}`, "Tomorrow", { variant: "secondary", size: "xs",
          onClick: (cx) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); deskAct(view, ["snooze", it.id, d.toISOString().slice(0, 19) + "Z"], cx); } }))));
  };

  // Sources that aren't connected or failed: one line each at the top.
  const status = Object.entries(data.sources ?? {}).filter(([, s]) => !s.ok).map(([name, s]) =>
    h_flex().id(`dks-${name}`).gap(8).items_center().px(10).py(6).rounded(R.md).bg(O.validating + "14").text_size(T.sm)
      .child(div().text_color(O.validating).child(name === "prs" ? "PR thread" : name[0].toUpperCase() + name.slice(1)))
      .child(div().flex_1().min_w(0).truncate().text_color(O.mutedFg).child(s.error ?? "couldn't refresh")));

  const list = v_flex().id("dk-list").when(!narrow, (el) => el.w(420).flex_none()).when(narrow, (el) => el.flex_1()).min_h(0).gap(8)
    .child(h_flex().gap(4).flex_wrap().children(SOURCES.map(([k, l]) => {
      const n = data.items.filter((i) => !k || i.source === k).length;
      return h_flex().id(`dkf-${k || "all"}`).h(28).px(10).gap(6).items_center().rounded_full().cursor_pointer()
        .bg(filter === k ? O.fg : NEUTRAL[900] + "cc").text_color(filter === k ? NEUTRAL[950] : O.fg).text_size(T.sm).font_medium()
        .on_click((_e, cx) => { view.deskFilter = k; setShared("pipeline.deskFilter", k); cx.notify(); })
        .child(l).when(n > 0, (el) => el.child(div().text_size(T.xs).opacity(0.7).child(String(n))));
    })))
    .children(status)
    .child(v_flex().id("dk-scroll").flex_1().min_h(0).p(6).gap(2).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
      .when(!items.length, (el) => el.child(div().p(20).text_size(T.base).text_color(O.mutedFg).child(view.desk ? "Nothing waiting on you." : "Reading your inbox…")))
      .children(GROUPS.flatMap(([g, label]) => {
        const gi = items.filter((i) => i.group === g);
        return gi.length ? [h_flex().px(8).pt(10).pb(4).gap(8).child(ui.label(label.toUpperCase()))
          .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(gi.length))), ...gi.map(row)] : [];
      })));

  const pane = sel ? itemPane(view, sel, narrow) : div().flex_1().flex().items_center().justify_center().text_size(T.base).text_color(O.passive)
    .child(items.length ? "Pick something on the left." : "");
  return h_flex().flex_1().min_h(0).gap(14).px(narrow ? 12 : 20).pt(8).pb(132).items_stretch()
    .when(!narrow || !sel, (el) => el.child(list))
    .when(!narrow || sel, (el) => el.child(pane));
}

function itemPane(view, it, narrow) {
  const busy = view.deskBusy;
  const btn = (id, label, args, variant = "secondary") => ui.button(id, busy === args[0] ? "…" : label, { variant, size: "xs", onClick: busy ? null : (cx) => deskAct(view, [args[0], it.id, ...args.slice(1)], cx) });
  const open = () => exec("open", [it.url]);
  const actions = h_flex().gap(6).flex_wrap();
  if (it.source === "prs") actions.child(btn("dka-approve", "Approve", ["approve"], "default")).child(btn("dka-rev", "Reviewed ✅", ["reviewed"]));
  if (it.source === "slack") actions.child(btn("dka-eyes", "👀", ["react", "eyes"]));
  if (it.source === "linear") actions.child(btn("dka-read", "Mark read", ["read"]));
  if (it.source === "bots") for (const [i, o] of (it.meta?.options ?? []).entries())
    actions.child(ui.button(`dka-opt-${i}`, o, { variant: i === 0 ? "default" : "secondary", size: "xs",
      onClick: (cx) => { view.answer?.({ id: it.meta.ticket, raw: { needs: { text: it.preview, from: it.meta.from } } }, o, cx); deskAct(view, ["done", it.id], cx); } }));
  if (it.url) actions.child(ui.button("dka-open", "Open ↗", { variant: "ghost", size: "xs", onClick: open }));
  actions.child(btn("dka-done", "Done", ["done"]));

  const reply = it.source === "slack" && view.deskReply
    ? v_flex().gap(6).child(div().h(72).child(Input.new(view.deskReply).w_full()))
      .child(h_flex().child(div().flex_1()).child(ui.button("dka-send", busy === "reply" ? "Sending…" : "Reply in thread", { variant: "default", size: "xs",
        onClick: busy ? null : (cx) => { const t = view.deskReply.value().trim(); if (!t) return; view.deskReply.set_value?.(""); deskAct(view, ["reply", it.id, t], cx); } })))
    : null;

  return v_flex().id("dk-pane").flex_1().min_w(0).min_h(0).p(18).gap(14).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
    .child(h_flex().gap(10).items_center()
      .when(narrow, (el) => el.child(ui.button("dka-back", "←", { variant: "ghost", size: "xs", onClick: (cx) => { view.deskSel = null; cx.notify(); } })))
      .child(face(it, 32))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(T.md).font_semibold().text_color(O.fg).child(it.who))
        .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(`${it.where} · ${ago(it.at)} ago`))))
    .when(Boolean(it.title), (el) => el.child(div().text_size(T.lg).font_semibold().line_height(1.35).text_color("#ffffff").child(plain(it.title))))
    .when(Boolean(it.preview) && it.preview !== it.title, (el) => el.child(markdown(plain(it.preview), "dkp")))
    .child(actions)
    .when(Boolean(reply), (el) => el.child(reply))
    .when(Boolean(view.deskError), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(view.deskError)));
}
