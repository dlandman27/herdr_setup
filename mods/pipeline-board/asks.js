// The Asks page (all → asks): everything waiting on Dylan in one place, grouped by kind and ordered by what
// it unblocks, the Queen's recommendation on each, answered by click or key (↑/↓, 1–9, Enter takes the
// recommendation, S snoozes, X selects for a batch), with standing rules Dylan sets. pipe inbox / answer /
// snooze / rule do the work; the board only draws and asks.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, setShared, shared } from "herdr";
import { navTop, navList, navNote } from "./navlist.js";
import { O, T, R, MONO } from "./look.js";
import * as ui from "./ui.js";
import { markdown } from "./md.js";
import { PIPE } from "./main.js"; // (a cycle, but only used while drawing and on clicks)

const KINDS = [["merge", "Merges"], ["release", "Releases"], ["write", "Go ahead (writes)"], ["plan", "Plans"], ["question", "Questions"], ["trust", "Trust prompts"], ["permission", "Permissions"]];
const KIND_COLOR = { merge: O.working, release: O.ready, write: O.review, plan: O.violet, question: O.mutedFg, trust: O.failed, permission: O.failed };
const ago = (iso) => { const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000); return s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const snoozed = (it) => Boolean(it.snooze) && new Date(it.snooze).getTime() > Date.now();
// The list (in the nav) and the page are separate copies: the picked ask and the batch's picks are shared.
const curKey = () => shared("pipeline.askSel") ?? null;
const setCur = (k) => setShared("pipeline.askSel", k);
const picks = () => new Set(shared("pipeline.askPicked") ?? []);
const setPicks = (set) => setShared("pipeline.askPicked", [...set]);

// Read the asks (and the standing rules) now, and every 20s while the page shows.
function load(view, cx) {
  if (view.asksBusy) return;
  view.asksBusy = true;
  cx.spawn(async (cx) => {
    const r = await exec(PIPE, ["inbox"]).catch(() => null);
    try { view.asks = JSON.parse(r?.stdout ?? "[]"); view.asksErr = null; } catch { view.asksErr = (r?.stderr || "pipe inbox failed").trim().split("\n").pop(); }
    const rl = await exec(PIPE, ["rule", "ls"]).catch(() => null);
    try { view.asksRules = JSON.parse(rl?.stdout ?? "[]"); } catch {}
    view.asksAt = Date.now();
    view.asksBusy = false;
    cx.notify();
  });
}

function act(view, cx, args, drop = []) {
  // (Gone from the list at once; the next read confirms.)
  if (drop.length) view.asks = (view.asks ?? []).filter((x) => !drop.includes(x.key));
  setPicks(new Set([...picks()].filter((k) => !drop.includes(k))));
  cx.notify();
  cx.spawn(async (cx) => {
    for (const a of args) await exec(PIPE, a).catch(() => null);
    view.asksBusy = false;
    load(view, cx);
  });
}

const answer = (view, cx, it, text) => act(view, cx, [["answer", it.key, text]], [it.key]);
const snooze = (view, cx, keys, dur) => act(view, cx, keys.map((k) => ["snooze", k, "--for", dur]), keys);

function model(view, cx) {
  if (!view.asks && !view.asksBusy) view.asksT = cx.timer.after(0, (cx) => load(view, cx));
  view.asksTick ??= cx.timer.every(20000, (cx) => { if (view.currentView?.() === "asks") load(view, cx); });
  const all = view.asks ?? [];
  const showSnoozed = Boolean(view.asksShowSnoozed);
  const list = all.filter((it) => showSnoozed || !snoozed(it));
  const hidden = all.filter(snoozed).length;
  // Grouped by kind; inside a kind, what unblocks the most first, then the longest waiting.
  const groups = KINDS.map(([k, l]) => [k, l, list.filter((it) => (it.ask ?? "question") === k)
    .sort((a, b) => ((b.unblocks ?? 0) - (a.unblocks ?? 0)) || String(a.at).localeCompare(String(b.at)))]).filter(([, , xs]) => xs.length);
  const order = groups.flatMap(([, , xs]) => xs);
  const curK = order.some((x) => x.key === curKey()) ? curKey() : order[0]?.key ?? null;
  const cur = order.find((x) => x.key === curK) ?? null;
  const picked = picks();
  const sel = [...picked].filter((k) => order.some((x) => x.key === k));

  const row = (it) => {
    const on = it.key === curK, isPicked = picked.has(it.key);
    return h_flex().id(`ask-${it.key}`).h(40).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
      .when(on, (el) => el.bg(O.fg + "1a")).when(!on, (el) => el.hover((st) => st.bg(O.hover)))
      .on_click((_e, cx) => { setCur(it.key); setShared("pipeline.goScope", { scope: "all", page: "asks", at: Date.now() }); cx.notify(); })
      .child(div().id(`asksel-${it.key}`).size(16).flex_none().rounded(R.xs).border(1).border_color(isPicked ? O.fg : O.border).bg(isPicked ? O.fg : "#00000000")
        .flex().items_center().justify_center().tooltip("Select for a batch (X)")
        .on_click((_e, cx) => { cx.stop_propagation(); const p2 = picks(); p2.has(it.key) ? p2.delete(it.key) : p2.add(it.key); setPicks(p2); cx.notify(); })
        .when(isPicked, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(O.page))))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(it.text))
      .when((it.unblocks ?? 0) > 0, (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.review).child(`⚡${it.unblocks}`)))
      .when(Boolean(it.rec), (el) => el.child(div().flex_none().px(6).h(18).rounded_full().border(1).border_color(O.border).flex().items_center()
        .text_size(T.xs).text_color(O.mutedFg).child(`Rec: ${it.rec.answer}`)))
      .when(snoozed(it), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child("snoozed")))
      .child(div().w(36).flex_none().text_right().font_family(MONO).text_size(T.xs).text_color(O.passive).child(it.at ? ago(it.at) : ""));
  };

  // The batch bar: answers common to every selected ask, snooze them all, or clear.
  const selItems = order.filter((x) => sel.includes(x.key));
  const common = selItems.length ? selItems.map((x) => x.options ?? []).reduce((a, b) => a.filter((o) => b.includes(o))) : [];
  const batch = selItems.length > 1 ? h_flex().flex_none().flex_wrap().gap(6).items_center().px(10).py(8).rounded(R.md).bg(O.fg + "0d").border(1).border_color(O.border)
    .child(div().text_size(T.sm).font_medium().text_color(O.fg).child(`${selItems.length} selected`))
    .child(div().flex_1())
    .children(common.slice(0, 3).map((o, i) => ui.button(`ab-${i}`, `Answer all: ${o}`, { variant: i ? "secondary" : "default", size: "xs",
      onClick: (cx) => act(view, cx, selItems.map((x) => ["answer", x.key, o]), selItems.map((x) => x.key)) })))
    .when(!common.length, (el) => el.child(div().text_size(T.xs).text_color(O.passive).child("No answer they share")))
    .child(ui.button("ab-snz", "Snooze 2h", { variant: "secondary", size: "xs", onClick: (cx) => snooze(view, cx, selItems.map((x) => x.key), "2h") }))
    .child(ui.button("ab-clr", "Clear", { variant: "ghost", size: "xs", onClick: (cx) => { setPicks(new Set()); cx.notify(); } })) : null;

  return { all, list, hidden, showSnoozed, groups, order, cur, row, batch };
}

// The nav's list: Asks with its count, the batch bar, then each kind's asks (click one: it opens on the page).
export function asksNav(view, cx) {
  const m = model(view, cx);
  return v_flex().id("asks-nav").size_full().min_h(0)
    .child(navTop(h_flex().w_full().h(32).gap(6).items_center()
      .child(div().pl(4).text_size(T.lg).font_semibold().text_color(O.fg).child("Asks"))
      .child(div().text_size(T.sm).text_color(O.mutedFg).child(String(m.list.length)))
      .child(div().flex_1())
      .when(m.hidden > 0, (el) => el.child(ui.button("asks-snz", m.showSnoozed ? "Hide snoozed" : `${m.hidden} snoozed`, { variant: "ghost", size: "xs",
        onClick: (cx) => { view.asksShowSnoozed = !m.showSnoozed; cx.notify(); } })))))
    .when(Boolean(m.batch), (el) => el.child(div().flex_none().px(8).pb(4).child(m.batch)))
    .child(navList("asks-list")
      .when(Boolean(view.asksErr), (el) => el.child(navNote(view.asksErr, { error: true })))
      .when(Boolean(view.asks) && !m.list.length, (el) => el.child(navNote("Nothing waiting on you.")))
      .children(m.groups.flatMap(([k, l, xs]) => [
        h_flex().id(`askg-${k}`).gap(6).items_center().px(6).pt(10).pb(4)
          .child(div().size(6).rounded_full().bg(KIND_COLOR[k] ?? O.mutedFg))
          .child(div().text_size(T.xs).font_medium().text_color(O.mutedFg).child(l))
          .child(div().text_size(T.xs).text_color(O.passive).child(String(xs.length))),
        ...xs.map(m.row)])));
}

export function asksPage(view, cx) {
  const { order, cur } = model(view, cx);
  // The selected ask, in full.
  const detail = cur ? v_flex().gap(14).min_w(0)
    .child(h_flex().gap(8).items_center()
      .child(div().size(8).flex_none().rounded_full().bg(KIND_COLOR[cur.ask] ?? O.mutedFg))
      .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child((KINDS.find(([k]) => k === cur.ask)?.[1] ?? "Ask").toUpperCase()))
      .child(div().flex_1())
      .child(div().text_size(T.xs).text_color(O.passive).child(`${cur.name ?? ""} · ${cur.at ? `${ago(cur.at)} ago` : ""}`)))
    .child(div().text_size(T.md).font_semibold().text_color(O.fg).child(`${cur.kind === "hive" ? cur.title : `${cur.id} · ${cur.title}`}`))
    .child(markdown(cur.text, `ask-md-${cur.key}`))
    .when(Boolean(cur.detail), (el) => el.child(div().p(10).rounded(R.md).bg(O.fg + "08").child(markdown(cur.detail, `ask-d-${cur.key}`, { size: T.sm, color: O.fg + "cc" }))))
    .when((cur.unblocks ?? 0) > 0, (el) => el.child(div().text_size(T.sm).text_color(O.review).child(`Unblocks ${cur.unblocks}: ${(cur.unblocks_ids ?? []).join(", ")}`)))
    .when(Boolean(cur.rec), (el) => el.child(v_flex().gap(4).p(10).rounded(R.md).border(1).border_color(O.border)
      .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child("QUEEN RECOMMENDS"))
      .child(div().text_size(T.sm).font_semibold().text_color(O.fg).child(cur.rec.answer))
      .when(Boolean(cur.rec.why), (e2) => e2.child(div().text_size(T.sm).line_height(1.45).text_color(O.mutedFg).child(cur.rec.why)))))
    .child(v_flex().gap(6).children((cur.options?.length ? cur.options : []).map((o, i) => {
      const rec = cur.rec?.answer === o;
      return h_flex().id(`ao-${i}`).w_full().min_h(36).px(12).gap(10).items_center().rounded(R.md).cursor_pointer()
        .bg(rec ? O.fg + "1a" : O.fg + "0a").border(1).border_color(rec ? O.fg + "40" : "#00000000").hover((st) => st.bg(O.fg + "1f"))
        .on_click((_e, cx) => answer(view, cx, cur, o))
        .child(div().size(20).flex_none().rounded(R.sm).bg(O.fg + "14").flex().items_center().justify_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(String(i + 1)))
        .child(div().flex_1().text_size(T.sm).font_medium().text_color(O.fg).child(o))
        .when(rec, (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child("Recommended · Enter")));
    })))
    .when(!(cur.options ?? []).length, (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child(cur.ask === "trust" || cur.ask === "permission" ? "Answer it in its terminal." : "No set answers: reply in its chat, or mark it done.")))
    .child(h_flex().gap(6).flex_wrap()
      .child(ui.button("as-snz2", "Snooze 2h", { variant: "secondary", size: "xs", onClick: (cx) => snooze(view, cx, [cur.key], "2h") }))
      .child(ui.button("as-snzt", "Until tomorrow", { variant: "secondary", size: "xs", onClick: (cx) => snooze(view, cx, [cur.key], "16h") }))
      .when(cur.kind !== "hive", (el) => el.child(ui.button("as-open", "Open ticket", { variant: "ghost", size: "xs", onClick: () => setShared("pipeline.openTicket", { id: cur.id, title: cur.title }) })))
      .when(!(cur.options ?? []).length && cur.kind !== "hive" && cur.kind !== "permission", (el) => el.child(ui.button("as-done", "Mark done", { variant: "ghost", size: "xs",
        onClick: (cx) => act(view, cx, [["clear", cur.id]], [cur.key]) })))
      .when((cur.options ?? []).length > 0 && ["write", "merge", "question", "plan"].includes(cur.ask), (el) => el.child(ui.button("as-rule", "Always answer like this…", { variant: "ghost", size: "xs",
        onClick: (cx) => { view.asksRuleFor = cur.key; view.asksRuleAns = cur.rec?.answer ?? cur.options[0]; cx.notify(); } }))))
    // A standing rule from this ask: its kind, words to match (optional), the answer; the sweep applies it.
    .when(view.asksRuleFor === cur.key, (el) => el.child(v_flex().gap(8).p(12).rounded(R.md).border(1).border_color(O.border)
      .child(div().text_size(T.sm).font_semibold().child(`Always answer ${cur.ask} asks${(view.asksRuleMatch?.value?.() ?? "").trim() ? " that mention…" : ""}`))
      .child(h_flex().relative().h(30).px(10).items_center().rounded(R.md).bg(O.fg + "0d").border(1).border_color(O.border)
        .child(ui.focusRing(view.asksRuleMatch, R.md))
        .child(div().flex_1().child(view.asksRuleMatch ? Input.new(view.asksRuleMatch).w_full().text_size(T.sm) : div())))
      .child(h_flex().gap(6).flex_wrap().children((cur.options ?? []).map((o, i) => ui.button(`ar-${i}`, o, { variant: view.asksRuleAns === o ? "default" : "secondary", size: "xs",
        onClick: (cx) => { view.asksRuleAns = o; cx.notify(); } }))))
      .child(h_flex().gap(6)
        .child(ui.button("ar-save", "Save rule", { variant: "default", size: "xs", onClick: (cx) => {
          const m = (view.asksRuleMatch?.value?.() ?? "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          act(view, cx, [["rule", "add", "--kind", cur.ask, "--answer", view.asksRuleAns, ...(m ? ["--match", m] : []), "--note", `${cur.ask}: ${m || "all"} → ${view.asksRuleAns}`]]);
          view.asksRuleFor = null; view.asksRuleMatch?.set_value?.("");
        } }))
        .child(ui.button("ar-x", "Cancel", { variant: "ghost", size: "xs", onClick: (cx) => { view.asksRuleFor = null; cx.notify(); } })))))
    : div().text_size(T.sm).text_color(O.mutedFg).child(view.asks ? "Nothing waiting on you." : "Reading what's waiting…");

  const rules = view.asksRules ?? [];
  const rulesBox = rules.length ? v_flex().gap(4).pt(8)
    .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child("STANDING RULES"))
    .children(rules.map((r) => h_flex().id(`rule-${r.n}`).gap(8).items_center().text_size(T.xs)
      .child(div().flex_1().min_w(0).truncate().text_color(O.fg + "cc").child(r.note || `${r.kind}: ${r.match || "all"} → ${r.answer}`))
      .child(div().flex_none().text_color(O.passive).child(`used ${r.used ?? 0}`))
      .child(ui.button(`rule-rm-${r.n}`, "Remove", { variant: "ghost", size: "xs", onClick: (cx) => act(view, cx, [["rule", "rm", String(r.n)]]) })))) : null;

  // Keys: ↑/↓ (or J/K) move, 1–9 answer, Enter takes the recommendation, S snoozes 2h, X selects.
  const keys = (e, cx) => {
    const i = order.findIndex((x) => x.key === cur?.key);
    const k = e.key;
    if (k === "down" || k === "j") { const n = order[Math.min(order.length - 1, i + 1)]; if (n) setCur(n.key); cx.notify(); }
    else if (k === "up" || k === "k") { const n = order[Math.max(0, i - 1)]; if (n) setCur(n.key); cx.notify(); }
    else if (cur && /^[1-9]$/.test(k) && cur.options?.[Number(k) - 1]) answer(view, cx, cur, cur.options[Number(k) - 1]);
    else if (cur && k === "enter" && cur.rec?.answer && (cur.options ?? []).includes(cur.rec.answer)) answer(view, cx, cur, cur.rec.answer);
    else if (cur && k === "s") snooze(view, cx, [cur.key], "2h");
    else if (cur && k === "x") { const p2 = picks(); p2.has(cur.key) ? p2.delete(cur.key) : p2.add(cur.key); setPicks(p2); cx.notify(); }
  };

  // The page: the picked ask in full (the list is in the nav), and the standing rules under it.
  const page = v_flex().id("asks-page").flex_1().min_h(0).px(12).pt(4).pb(12)
    // (Centred: the ask in a column down the middle of the page.)
    .child(v_flex().id("asks-detail").flex_1().min_h(0).p(24).gap(12).items_center().rounded(R.box).bg(O.fg + "08").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(760).gap(12)
        .child(detail)
        .when(Boolean(rulesBox), (el) => el.child(div().h(1).bg(O.border)).child(rulesBox)))
      .child(div().pt(12).text_size(T.xs).text_color(O.passive).child("↑↓ move · 1–9 answer · Enter takes the recommendation · S snooze · X select")));
  return view.asksFocus ? page.track_focus(view.asksFocus).on_key_down(keys) : page;
}
