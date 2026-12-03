// What a chat's agent is doing right now, and a small squiggle animation for each kind of work (shown
// under the thread while it works). Every animation is a few fixed shapes moved by looping motion
// (left, width, opacity, spin), so nothing is redrawn per frame: a render has 50ms in all.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { O, T, SQ } from "./look.js";
import { squiggleDots } from "./squiggle.js";

const WAVE = "mods/pipeline-board/hive/squiggle-h.svg";
const RING = "mods/pipeline-board/hive/squiggle-ring.svg";

// The kinds of work, by tool name (MCP tools count as "using").
const READS = new Set(["Read", "Grep", "Glob", "ToolSearch", "WebFetch", "WebSearch", "LS", "NotebookRead"]);
const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const RUNS = new Set(["Bash", "BashOutput", "KillShell", "Monitor"]);
const DELEGATES = new Set(["Agent", "Task", "SendMessage", "Workflow"]);
const ASKS = new Set(["AskUserQuestion", "ExitPlanMode"]);

const base = (p) => String(p ?? "").trim().split(/[\\/]/).filter(Boolean).pop() ?? "";
const clip = (s, n = 48) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// { kind, label, color } from the newest tool line ("⚙ Name: what") of the thread's last item, or null
// (thinking). `blocked`: Herdr says its terminal is waiting on a prompt.
export function activityOf(tail, blocked) {
  if (blocked) return { kind: "waiting", label: "Waiting for you · open its terminal", color: O.failed };
  const line = [...(tail?.tools ?? [])].reverse().find((l) => l.startsWith("⚙ "));
  if (!line) return null;
  const m = /^⚙ ([^:]+):\s?(.*)$/.exec(line) ?? [null, line.slice(2), ""];
  const name = m[1].trim(), what = m[2];
  if (ASKS.has(name)) return { kind: "waiting", label: "Waiting for your answer", color: O.failed };
  if (READS.has(name)) {
    const verb = name === "Read" ? "Reading" : name.startsWith("Web") ? "Browsing" : "Searching";
    return { kind: "reading", label: `${verb} ${clip(name === "Read" ? base(what) : what, 40)}`.trim(), color: SQ.more };
  }
  if (EDITS.has(name)) return { kind: "editing", label: `Editing ${clip(base(what), 40)}`.trim(), color: SQ.move };
  // (The transcript keeps a command's description, "Install the fix", when it has one: shown as is.)
  if (RUNS.has(name)) return { kind: "running", label: what ? clip(what, 56) : "Running a command", color: O.ready };
  if (DELEGATES.has(name)) return { kind: "delegating", label: what ? `Delegating · ${clip(what, 40)}` : "Delegating", color: O.gold };
  if (name.startsWith("mcp__")) {
    const server = name.split("__")[1]?.replace(/^claude_ai_/, "").replace(/^plugin_([^_]+)_.*$/, "$1").replace(/_/g, " ") ?? "";
    return { kind: "reading", label: `Using ${server.charAt(0).toUpperCase() + server.slice(1)}`, color: SQ.more };
  }
  if (name === "TodoWrite") return { kind: "thinking", label: "Planning", color: SQ.more };
  if (name === "Skill") return { kind: "delegating", label: what ? `Using the ${clip(what, 32)} skill` : "Using a skill", color: O.gold };
  return { kind: "thinking", label: `Using ${name}`, color: SQ.more };
}

// A wave strip w px wide (the squiggle-h tile, clipped).
const wave = (w, color, opacity = 1) => div().relative().w(w).h(8).overflow_hidden().opacity(opacity)
  .child(svg(WAVE).absolute().top(0).left(0).w(3000).h(8).text_color(color));

// The animation for one kind of work, about 44×16.
export function activityMark(kind, color) {
  const box = () => div().relative().w(44).h(16).flex_none();
  switch (kind) {
    // Reading: a bright patch skims back and forth along a faint wave, like eyes over a line of text.
    case "reading":
      return box().child(div().absolute().top(4).left(0).child(wave(44, color, 0.3)))
        .child(div().absolute().top(4).w(14).h(8).overflow_hidden().loop("left", { from: 0, to: 30, period: 1400 })
          .child(div().absolute().top(0).left(0).child(wave(14, color))));
    // Editing: a wave drawn in like a pen stroke (then wiped back), the pen's dot riding its tip.
    case "editing":
      return box().child(div().absolute().top(4).left(0).h(8).overflow_hidden().loop("width", { from: 2, to: 40, period: 1800, easing: "ease-in-out" })
        .child(svg(WAVE).absolute().top(0).left(0).w(3000).h(8).text_color(color))
        .child(div().absolute().top(2).right(0).size(4).rounded_full().bg(color)));
    // Running a command: a squiggle ring turning round a prompt mark.
    case "running":
      return box().child(h_flex().absolute().top(0).left(0).h(16).gap(4).items_center()
        .child(div().relative().size(16)
          .child(svg(RING).absolute().top(-2).left(-2).size(20).text_color(color).spin(1100)))
        .child(div().text_size(10).font_bold().text_color(color).child(">_")));
    // Delegating: three dots weaving round each other (two motions at different speeds each).
    case "delegating":
      return box().children([0, 1, 2].map((i) => div().absolute().top(0).w(6).h(16)
        .loop("left", { from: 2 + i * 4, to: 30 - i * 4, period: 1000 + i * 260 })
        .child(div().absolute().left(0).size(6).rounded_full().bg(color).opacity(1 - i * 0.2)
          .loop("top", { from: 1 + i * 2, to: 10 - i, period: 700 + i * 190 }))));
    // Waiting on you: a squiggle ring breathing in and out, never settling.
    case "waiting":
      return box().child(div().absolute().top(-2).left(0).size(20).loop("opacity", { from: 0.25, to: 1, period: 1200 })
        .child(svg(RING).size(20).text_color(color)))
        .child(div().absolute().top(5).left(7).size(6).rounded_full().bg(color));
    // Done: a check in a still ring.
    case "done":
      return box().child(div().absolute().top(-2).left(0).size(20).child(svg(RING).size(20).text_color(color)))
        .child(div().absolute().top(0).left(0).w(20).h(16).flex().items_center().justify_center().text_size(10).font_bold().text_color(color).child("✓"));
    default:
      return squiggleDots(color);
  }
}

// The row under the thread: the animation, what it's doing, and how long since your message.
export function activityRow(act, color, label, since) {
  return h_flex().id("tm-working").pl(2).pt(2).gap(8).items_center()
    .child(activityMark(act, color))
    .child(div().min_w(0).truncate().text_size(T.sm).italic().text_color(color).child(label))
    .when(Boolean(since), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(since)));
}

// A question the agent is asking (its AskUserQuestion dialog) or a permission it wants, as a card in the
// thread. One single-choice question: clicking an option answers it. Several questions or pick-several:
// pick in the card, then Send answers replays the picks as key presses in the dialog (checked against
// Claude Code's dialog: a single-choice question's number picks it and moves on; a pick-several
// question's numbers tick options, then Down past them to Next and Enter; the review screen's 1 submits).
// A permission is Allow once (Enter) / Deny (Esc).
// `need` is the session's entry from pipe-hook's list (shared "pipeline.sessNeeds"); `press(keys, cx)`
// sends keys (or a list of key groups) to its terminal, null when it isn't in a Herdr terminal;
// `openTerm()` opens that terminal; `picks` holds the card's choices ({ question index: [option index] }).
// The dialog's key presses for the picks, in groups (one per screen): a single-choice question's
// number; a pick-several question's numbers, then Down past its options and "Type something" to
// Next and Enter; then 1 on the review screen (Submit answers).
export function answerKeys(qs, picks) {
  const groups = [];
  qs.forEach((q, qi) => {
    const on = picks[qi] ?? [];
    if (q.multiSelect) {
      groups.push(on.map((i) => String(i + 1)));
      groups.push([...Array((q.options ?? []).length + 1).fill("down"), "enter"]);
    } else groups.push([String(on[0] + 1)]);
  });
  groups.push(["1"]);
  return groups;
}

export function questionCard(need, press, openTerm, { markdown, squiggled, sizes, mono, picks }) {
  const qs = need.questions ?? [];
  const oneShot = need.dialog && qs.length === 1 && !qs[0].multiSelect;
  // Red only says "needs you" (the outline and the header); the rest is the chat's own colours: quiet
  // neutral rows, your picks in ember (yours), Send in ember like the message box's.
  const red = O.needs, you = SQ.you;
  const chosen = (qi) => picks[qi] ?? [];
  const pick = (qi, i, multi, cx) => {
    const now = chosen(qi);
    picks[qi] = multi ? (now.includes(i) ? now.filter((x) => x !== i) : [...now, i].sort((a, b) => a - b)) : [i];
    cx.notify();
  };
  const ready = qs.length > 0 && qs.every((_, qi) => chosen(qi).length > 0);
  const sendAll = (cx) => press(answerKeys(qs, picks), cx);
  const option = (q, qi, o, i) => {
    const on = chosen(qi).includes(i);
    const mark = q.multiSelect ? (on ? "✓" : "") : String(i + 1);
    return h_flex().id(`tq-opt-${qi}-${i}`).w_full().gap(10).items_start().px(12).py(9).rounded(10)
      .bg(on ? you + "1f" : O.fg + "08").border(1).border_color(on ? you + "8c" : O.fg + "14")
      .when(Boolean(press), (el) => el.cursor_pointer().hover((st) => st.bg(on ? you + "2e" : O.fg + "12"))
        .on_click((_e, cx) => (oneShot ? press([String(i + 1)], cx) : pick(qi, i, Boolean(q.multiSelect), cx))))
      .child(div().flex_none().size(20).when(Boolean(q.multiSelect), (el) => el.rounded(5)).when(!q.multiSelect, (el) => el.rounded_full())
        .when(on, (el) => el.bg(you)).when(!on, (el) => el.border(1.5).border_color(O.fg + "40"))
        .flex().items_center().justify_center()
        .text_size(T.xs).font_bold().text_color(on ? "#1c1917" : O.mutedFg).child(mark))
      .child(div().flex_1().min_w(0).flex().flex_col().gap(2)
        .child(div().text_size(T.sm).font_semibold().text_color(O.fg).child(o.label ?? String(o)))
        .when(Boolean(o.description), (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child(o.description))));
  };
  const head = h_flex().gap(8).items_center()
    // (Just the ring: the mark's box is sized for the working row's wider animations.)
    .child(div().w(20).h(16).flex_none().overflow_hidden().child(activityMark("waiting", red)))
    .child(div().text_size(T.sm).font_semibold().text_color(O.fg)
      .child(need.kind === "permission" ? "Wants your permission" : qs.length > 1 ? `Asking you ${qs.length} questions` : "Asking you"));
  let body;
  if (need.kind === "permission") {
    body = [
      need.text ? div().text_size(T.base).text_color(O.fg).child(need.text) : null,
      need.detail ? div().w_full().px(10).py(8).rounded(8).bg(O.bg).border(1).border_color(O.border).font_family(mono).text_size(T.xs).text_color(O.fg).child(need.detail) : null,
      press ? h_flex().gap(8)
        .child(h_flex().id("tq-allow").h(30).px(14).items_center().rounded_full().bg(O.ready).cursor_pointer().text_size(T.sm).font_semibold().text_color("#0b1a10")
          .hover((st) => st.opacity(0.85)).on_click((_e, cx) => press(["enter"], cx)).child("Allow once"))
        .child(h_flex().id("tq-deny").h(30).px(14).items_center().rounded_full().bg(O.fg + "0f").cursor_pointer().text_size(T.sm).font_semibold().text_color(O.fg)
          .hover((st) => st.bg(O.fg + "1a")).on_click((_e, cx) => press(["esc"], cx)).child("Deny")) : null,
    ];
  } else if (qs.length) {
    body = qs.map((q, qi) => div().w_full().flex().flex_col().gap(6)
      .when(qs.length > 1, (el) => el.child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg)
        .child(`${qi + 1} of ${qs.length}${q.header ? ` · ${q.header}` : ""}${q.multiSelect ? " · pick any" : ""}`)))
      .when(qs.length === 1 && Boolean(q.multiSelect), (el) => el.child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child("Pick any")))
      .child(div().w_full().child(markdown(q.question ?? "", `tq-q-${qi}`)))
      .children((q.options ?? []).map((o, i) => option(q, qi, o, i))));
    if (!oneShot && press) body.push(h_flex().id("tq-send").h(32).px(16).gap(6).items_center().rounded_full().flex_none()
      .text_size(T.sm).font_semibold()
      .when(ready, (el) => el.bg(you).text_color("#1c1917").cursor_pointer().hover((st) => st.bg("#fbbf24")).on_click((_e, cx) => sendAll(cx)))
      .when(!ready, (el) => el.bg(O.muted).text_color(O.mutedFg))
      .child(ready ? "Send answers" : qs.length > 1 ? "Answer each question to send" : "Pick at least one"));
  } else body = [need.text ? div().w_full().child(markdown(need.text, "tq-text")) : null];
  const foot = h_flex().gap(10).items_center()
    .when(Boolean(openTerm), (el) => el.child(div().id("tq-term").text_size(T.xs).text_color(O.mutedFg).cursor_pointer()
      .hover((st) => st.text_color(O.fg)).on_click(() => openTerm()).child("Something else? Answer in its terminal ›")))
    .when(!press, (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child("It isn't in a Herdr terminal: answer it where it's running.")));
  return squiggled(div().id("tq-card").w_full().max_w(640).flex().flex_col().gap(12).p(16).rounded(14).bg(O.fg + "06")
    .child(head).children(body.filter(Boolean)).child(foot), "question", sizes, red + "99", { r: 14, amp: 1.1, period: 13 });
}
