// Needs you, for any Claude Code session (not only pipeline bots): pipe-hook writes a session that's
// waiting on Dylan to ~/.claude/pipeline/needs, `desk needs` lists them (dropping ones that moved on).
// The chores copy polls it into shared "pipeline.sessNeeds"; the Needs you page draws them with the
// board's own needItem. Hive can answer a session running in a Herdr terminal (a dialog's option or a
// permission is a key press there, a question its turn ended on is a reply); one elsewhere is listed
// with its transcript a click away.
import { div, svg } from "gpui-kit";
import { exec, shared, setShared, props, terminals, agents, window as herdrWindow, home, closeOverlay } from "herdr";
import { O, T, R, MONO } from "./look.js";
import * as ui from "./ui.js";
import { DESK, HSEND } from "./home.js";
import { openSession } from "./sessions.js";
import { navHist } from "./recent.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

const EMBER = "#f08a4b";

export const sessionNeeds = () => shared("pipeline.sessNeeds") ?? [];

// Poll `desk needs` (the chores copy only); share the list when it changed.
export function pollSessionNeeds(cx) {
  return cx.spawn(async () => {
    const r = await exec(DESK, ["needs"], { timeout: 20000 }).catch(() => null);
    if (r?.code !== 0) return;
    let list = null;
    try { list = JSON.parse(r.stdout); } catch { return; }
    list = list.filter((n) => !settled(n) || (exec(DESK, ["needs", "--drop", n.id]).catch(() => null), false));
    if (JSON.stringify(list) !== JSON.stringify(sessionNeeds())) setShared("pipeline.sessNeeds", list);
  });
}

// No longer waiting on Dylan, though its claude hasn't written since: a permission or prompt its Herdr
// terminal isn't showing any more (granted, and the tool still running), or a chat he's looking at now
// (a question its turn ended on, once seen, is handled: he answers there or leaves it).
function settled(n) {
  const age = Date.now() - Date.parse(n.at ?? "");
  if (!(age > 10000)) return false;
  if (n.addr && n.kind !== "question") {
    const st = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]).get(n.addr);
    if (st && st !== "blocked") return true;
  }
  // (A dialog or permission still blocks it until answered: only a question its turn ended on clears.)
  if (n.kind !== "question" || n.dialog) return false;
  const h = navHist(), here = h.list[h.i];
  const a = here?.open?.agent;
  return Boolean(herdrWindow()?.active) && (here?.key === `session:${n.id}` || (a && ((n.addr && a.addr === n.addr) || a.session === n.id)));
}

// Gone from the list at once (answered or dismissed); the file goes too, so the next poll agrees.
function drop(n) {
  setShared("pipeline.sessNeeds", sessionNeeds().filter((x) => x.id !== n.id));
  return exec(DESK, ["needs", "--drop", n.id]).catch(() => null);
}

const folder = (cwd) => String(cwd ?? "").split("/").filter(Boolean).slice(-1)[0] ?? "";

const face = () => div().size(30).flex_none().rounded_full().bg(EMBER + "33").border(1).border_color(EMBER + "80")
  .flex().items_center().justify_center()
  .child(svg("mods/pipeline-board/icons/bot.svg").size(15).text_color(EMBER));

// What Hive does with a session: its chat (in Herdr), or its transcript on the Agents page.
export function openIt(view, n) {
  // (From the top bar's dropdown: shut it, or the chat opens hidden behind it.)
  if (props()?.needsMenu && props()?.overlay != null) { try { closeOverlay(props().overlay); } catch {} }
  const a = { key: `sess-${n.id}`, session: n.id, cwd: n.cwd, addr: n.addr, role: "assistant", robot: null, queen: null,
    project: null, ticket: null, who: n.title ?? "Claude" };
  // (From the top bar's copy, the board opens it.)
  if (n.addr) return props()?.part === "drag" ? view.askBoard("chat", "right", { agent: a }) : view.popChat(a);
  openSession({ id: n.id, title: n.title ?? folder(n.cwd), active: true });
  setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() });
}

// One waiting session as a Needs you item.
export function sessionNeedItem(view, n) {
  const id = `sneed-${n.id.slice(0, 8)}`;
  const here = Boolean(n.addr) && !(shared("pipeline.down") ?? []).includes(n.addr);
  const keys = (list, cx) => cx.spawn(async (cx) => {
    await exec(HC, ["keys", n.addr, ...list]).catch(() => null);
    await drop(n);
    cx.notify();
  });
  const qs = n.questions ?? [];
  // A dialog with one single-choice question: each option is its number key. More questions (or
  // multi-select) need the session itself.
  const simple = n.dialog && qs.length === 1 && !qs[0].multiSelect;
  const text = n.dialog && qs.length > 1 ? qs.map((q, i) => `${i + 1}. ${q.question}`).join("\n") : n.text;
  const choices = here && simple ? (qs[0].options ?? []).map((o, i) => [o.description ? `${o.label} · ${o.description}` : o.label, (cx) => keys([String(i + 1)], cx)]) : [];
  const actions = [];
  if (n.kind === "permission" && n.detail) actions.push(div().w_full().max_w(860).px(10).py(8).rounded(R.md).bg(O.bg).border(1).border_color(O.border)
    .font_family(MONO).text_size(T.xs).text_color(O.fg).line_height(1.5).child(n.detail));
  if (here && n.kind === "permission") actions.push(
    ui.button(`${id}-yes`, "Allow once", { variant: "default", onClick: (cx) => keys(["enter"], cx) }),
    ui.button(`${id}-no`, "Deny", { variant: "destructive", onClick: (cx) => keys(["esc"], cx) }));
  // A question the turn ended on: answer it right here.
  if (here && n.kind === "question" && !n.dialog) actions.push(view.needReplyFor === n.id
    ? replyBox(view, n, id)
    : ui.button(`${id}-reply`, "Reply", { variant: "default", onClick: (cx) => { view.needReplyFor = n.id; view.needReply?.set_value?.(""); cx.notify(); } }));
  if (here && n.dialog && !simple) actions.push(ui.button(`${id}-ans`, "Answer in its chat", { variant: "default", onClick: () => openIt(view, n) }));
  if (!here) actions.push(div().text_size(T.sm).text_color(O.mutedFg).child(n.addr ? "Its terminal isn't running." : "Running outside Herdr: answer it in its own terminal."));
  return view.needItem(id, {
    edge: n.kind === "permission" ? O.review : n.kind === "waiting" ? O.validating : O.needs,
    face: face(), who: "Claude", tint: EMBER, where: folder(n.cwd), title: n.title ?? null, since: n.at, text,
    onClick: () => openIt(view, n), choices, actions,
    tools: [
      ui.button(`${id}-open`, n.addr ? "Open chat" : "Transcript", { variant: "outline", size: "xs", onClick: () => openIt(view, n) }),
      ui.button(`${id}-x`, "Dismiss", { variant: "ghost", size: "xs", onClick: (cx) => { drop(n); cx.notify(); } }),
    ],
  });
}

// The reply box under a question (one box, shared: it shows under the need Reply was pressed on).
function replyBox(view, n, id) {
  const send = (cx) => {
    const text = (view.needReply?.value() ?? "").trim();
    if (!text) return;
    view.needReply.set_value("");
    view.needReplyFor = null;
    cx.spawn(async (cx) => {
      await exec(HSEND, [n.addr, text]).catch(() => null);
      await drop(n);
      cx.notify();
    });
  };
  view.needReplySend = send;
  return div().w_full().max_w(720).flex().flex_col().gap(8)
    .child(div().w_full().px(10).py(6).rounded(R.md).bg(O.bg).border(1).border_color(O.input).child(view.needReplyEl()))
    .child(div().flex().gap(8)
      .child(ui.button(`${id}-send`, "Send", { variant: "default", onClick: send }))
      .child(ui.button(`${id}-cancel`, "Cancel", { variant: "ghost", onClick: (cx) => { view.needReplyFor = null; cx.notify(); } })));
}
