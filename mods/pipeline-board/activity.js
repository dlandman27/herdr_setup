// What a chat's agent is doing right now, and a small squiggle animation for each kind of work (shown
// under the thread while it works). Every animation is a few fixed shapes moved by looping motion
// (left, width, opacity, spin), so nothing is redrawn per frame: a render has 50ms in all.
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { O, T, R, SQ, MONO } from "./look.js";
import * as ui from "./ui.js";
import { squiggleDots } from "./squiggle.js";

const WAVE = "mods/pipeline-board/hive/squiggle-h.svg";
const RING = "mods/pipeline-board/hive/squiggle-ring.svg";

// The kinds of work, by tool name (MCP tools count as "using").
const READS = new Set(["Read", "Grep", "Glob", "ToolSearch", "WebFetch", "WebSearch", "LS", "NotebookRead"]);
const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const RUNS = new Set(["Bash", "BashOutput", "KillShell", "Monitor"]);
const DELEGATES = new Set(["Agent", "Task", "SendMessage", "Workflow"]);
const ASKS = new Set(["AskUserQuestion", "ExitPlanMode"]);

// An MCP server's site, for its icon beside "Using …" (lower-case name, spaces dropped). Others: <name>.com.
const SITES = { notion: "notion.so", linear: "linear.app", slack: "slack.com", github: "github.com", figma: "figma.com",
  gmail: "mail.google.com", googlecalendar: "calendar.google.com", googledrive: "drive.google.com", googledocs: "docs.google.com",
  googlesheets: "sheets.google.com", googleslides: "slides.google.com", granola: "granola.ai", amplitude: "amplitude.com",
  datadog: "datadoghq.com", datadog2: "datadoghq.com", sentry: "sentry.io", vercel: "vercel.com", atlassian: "atlassian.com",
  asana: "asana.com", hubspot: "hubspot.com", intercom: "intercom.com", context7: "context7.com", devinmcp: "devin.ai",
  canva: "canva.com", box: "box.com", dropbox: "dropbox.com", pagerduty: "pagerduty.com", postman: "postman.com",
  ramp: "ramp.com", mobbin: "mobbin.com", maze: "maze.co", monday: "monday.com", mondaycom: "monday.com",
  mongodbatlas: "mongodb.com", claudedocs: "claude.ai", claudedata: "claude.ai", meetings: "claude.ai", blender: "blender.org" };
const siteOf = (server) => { const k = server.toLowerCase().replace(/[^a-z0-9]/g, ""); return SITES[k] ?? (/^[a-z0-9]+$/.test(k) ? `${k}.com` : null); };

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
  // (`detail`: the whole command or task, shown under the row with ⌃B / Esc.)
  if (RUNS.has(name)) return { kind: "running", label: what ? clip(what, 56) : "Running a command", color: O.ready, detail: what };
  if (DELEGATES.has(name)) return { kind: "delegating", label: what ? `Delegating · ${clip(what, 40)}` : "Delegating", color: O.gold, detail: what };
  if (name.startsWith("mcp__")) {
    const server = name.split("__")[1]?.replace(/^claude_ai_/, "").replace(/^plugin_([^_]+)_.*$/, "$1").replace(/_/g, " ") ?? "";
    return { kind: "reading", label: `Using ${server.charAt(0).toUpperCase() + server.slice(1)}`, color: SQ.more, site: siteOf(server) };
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
// `icon`: a local image (an MCP app's icon) shown before the label.
export function activityRow(act, color, label, since, icon = null) {
  return h_flex().id("tm-working").pl(2).pt(2).gap(8).items_center()
    .child(activityMark(act, color))
    .when(Boolean(icon), (el) => el.child(image(icon).size(14).flex_none().rounded(R.sm)))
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

export function questionCard(need, press, openTerm, { markdown, squiggled, sizes, picks }) {
  // Drawn like a Needs you item (a card washed in the needs colour with its stripe down the left, the
  // answers as the same bordered rows), so it reads as the same thing in the chat. A pick is a
  // selection: the app's squiggle round the row, in ember (yours).
  const qs = need.questions ?? [];
  const oneShot = need.dialog && qs.length === 1 && !qs[0].multiSelect;
  const edge = need.kind === "permission" ? O.review : O.needs;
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
    const box = div().size(20).flex_none().rounded(R.sm).flex().items_center().justify_center().font_family(MONO).text_size(T.xs)
      .bg(on ? SQ.you + "33" : O.muted).text_color(on ? SQ.you : O.mutedFg)
      .child(q.multiSelect ? (on ? "✓" : "") : String(i + 1));
    const row = h_flex().id(`tq-opt-${qi}-${i}`).w_full().min_h(36).py(7).px(10).gap(10).items_center().rounded(R.md)
      .border(1).border_color(O.input).bg(O.bg)
      .when(Boolean(press), (el) => el.cursor_pointer().hover((st) => st.bg(O.muted))
        .on_click((_e, cx) => (oneShot ? press([String(i + 1)], cx) : pick(qi, i, Boolean(q.multiSelect), cx))))
      .child(box)
      .child(div().flex_1().min_w(0).flex().flex_col().gap(1)
        .child(div().text_size(T.base).font_medium().line_height(1.35).text_color(O.fg).child(o.label ?? String(o)))
        .when(Boolean(o.description), (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child(o.description))));
    return on ? squiggled(row, `tq-sel-${qi}-${i}`, sizes, SQ.you + "d9", { r: 8, amp: 1.1, period: 10 }) : row;
  };
  const what = need.kind === "permission" ? "wants your permission" : qs.length > 1 ? `has ${qs.length} questions` : "has a question";
  const head = h_flex().gap(8).items_center().min_w(0)
    .child(div().w(20).h(16).flex_none().overflow_hidden().child(activityMark("waiting", edge)))
    .child(div().flex_none().text_size(T.base).font_semibold().text_color(O.fg).child("Claude"))
    .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(what));
  let body;
  if (need.kind === "permission") {
    body = [
      need.text ? div().text_size(T.base).line_height(1.55).text_color(O.fg).child(need.text) : null,
      need.detail ? div().w_full().px(10).py(8).rounded(R.md).bg(O.bg).border(1).border_color(O.border).font_family(MONO).text_size(T.xs).line_height(1.5).text_color(O.fg).child(need.detail) : null,
      press ? h_flex().gap(8)
        .child(ui.button("tq-allow", "Allow once", { variant: "default", onClick: (cx) => press(["enter"], cx) }))
        .child(ui.button("tq-deny", "Deny", { variant: "destructive", onClick: (cx) => press(["esc"], cx) })) : null,
    ];
  } else if (qs.length) {
    body = qs.map((q, qi) => div().w_full().flex().flex_col().gap(6)
      .when(qs.length > 1 || Boolean(q.multiSelect), (el) => el.child(ui.label(
        [qs.length > 1 ? `${qi + 1} of ${qs.length}` : null, q.header, q.multiSelect ? "pick any" : null].filter(Boolean).join(" · "))))
      .child(div().w_full().text_size(T.base).line_height(1.55).child(markdown(q.question ?? "", `tq-q-${qi}`)))
      .child(div().w_full().flex().flex_col().gap(6).children((q.options ?? []).map((o, i) => option(q, qi, o, i)))));
    if (!oneShot && press) body.push(h_flex().gap(10).items_center()
      .child(ui.button("tq-send", "Send answers", { variant: ready ? "default" : "secondary", onClick: ready ? (cx) => sendAll(cx) : null }))
      .when(!ready, (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child(qs.length > 1 ? "Answer each question first" : "Pick at least one"))));
  } else body = [need.text ? div().w_full().child(markdown(need.text, "tq-text")) : null];
  const foot = h_flex().gap(8).items_center()
    .when(Boolean(openTerm), (el) => el.child(ui.button("tq-term", "Answer in its terminal", { variant: "ghost", size: "xs", onClick: () => openTerm() })))
    .when(!press, (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child("It isn't in a Herdr terminal: answer it where it's running.")));
  return ui.card("tq-card", { wash: edge }).w_full().max_w(680).overflow_hidden()
    .child(h_flex().w_full()
      .child(div().w(3).flex_none().bg(edge))
      .child(div().flex_1().min_w(0).flex().flex_col().px(16).py(12).gap(12).child(head).children(body.filter(Boolean)).child(foot)));
}
