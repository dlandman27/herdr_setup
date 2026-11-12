// Closed Claude Code sessions, newest first, searchable. Clicking one resumes it in a
// new tab; lumon-agents gives that terminal the next free character.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, theme, exec, appHome, home, layout } from "herdr";

const HEADER = 41;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Collapsed = the block shrunk to its header; the layout remembers it.
const collapsed = () => (find(layout(), "sessions")?.size?.px ?? Infinity) <= HEADER;
const toggle = () => run("layout.resize", collapsed() ? { id: "sessions", weight: 1 } : { id: "sessions", px: HEADER });

const SHOWN = 150;
const NODES = ["node", "/opt/homebrew/bin/node", "/usr/local/bin/node"];

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  return d < 14 ? `${d}d` : `${Math.round(d / 7)}w`;
}

export default class Sessions extends View {
  init(_props, cx) {
    this.list = [];
    this.error = null;
    this.filter = "";
    this.opening = new Set();
    this.input = InputState.new({ placeholder: "Search sessions" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); cx.notify(); });
    this.refresh(cx);
    cx.timer.every(20000, (cx) => this.refresh(cx));
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      const script = `${appHome()}/mods/lumon-sessions/scan.mjs`;
      try {
        let r;
        for (const node of NODES) {
          try { r = await exec(node, [script], { timeout: 60000 }); break; } catch {}
        }
        if (!r) throw new Error("node not found");
        if (r.code && r.code !== 0) throw new Error(r.stderr?.trim() || `scan exited ${r.code}`);
        this.list = JSON.parse(r.stdout);
        this.error = null;
        for (const id of this.opening) if (this.list.find((s) => s.id === id)?.live) this.opening.delete(id);
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  resume(s, cx) {
    this.opening.add(s.id);
    run("tab.new", { name: s.title?.slice(0, 40), folder: s.cwd, argv: ["claude", "--resume", s.id] });
    cx.notify();
    cx.timer.after(4000, (cx) => this.refresh(cx));
  }

  render(cx) {
    const t = theme();
    const f = this.filter.trim().toLowerCase();
    const closed = this.list.filter((s) => !s.live && !this.opening.has(s.id));
    const words = f.split(/\s+/).filter(Boolean);
    const hits = words.length
      ? closed.filter((s) => {
          const hay = `${s.title ?? ""} ${s.prompt ?? ""} ${s.cwd} ${s.id}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : closed;
    const shown = hits.slice(0, SHOWN);
    const where = (cwd) => (cwd === home() ? null : cwd.replace(home(), "~"));

    const row = (s) => {
      const folder = where(s.cwd);
      return v_flex()
        .id(`ses-${s.id}`)
        .flex_none()
        .px(8)
        .py(5)
        .gap(1)
        .rounded(8)
        .cursor_pointer()
        .hover((st) => st.bg(t.hover))
        .tooltip(`Resume in a new tab\n${s.cwd}\n${s.id}`)
        .on_click((_e, cx) => this.resume(s, cx))
        .child(
          h_flex()
            .items_center()
            .gap(8)
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(s.title || s.id))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(s.at))),
        )
        .child(
          div()
            .truncate()
            .text_size(11.5)
            .text_color(t.dim)
            .child(folder ? `${folder} · ${s.prompt ?? ""}` : (s.prompt ?? "")),
        );
    };

    const shut = collapsed();
    return v_flex()
      .id("root")
      .size_full()
      .min_h(0)
      .text_size(13)
      .border_t(1)
      .border_color(t.border)
      .child(
        h_flex()
          .id("ses-header")
          .px(16)
          .h(HEADER)
          .pt(14)
          .pb(5)
          .flex_none()
          .items_center()
          .justify_between()
          .cursor_pointer()
          .on_click(() => toggle())
          .child(
            h_flex()
              .gap(4)
              .items_center()
              .text_size(11.5)
              .font_medium()
              .text_color(t.dim)
              .hover((s) => s.text_color(t.foreground))
              .child("Sessions")
              .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).flex_none()),
          )
          .child(
            div()
              .id("ses-refresh")
              .text_size(11)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.text_color(t.foreground))
              .tooltip("Rescan")
              .on_click((_e, cx) => { cx.stop_propagation(); this.refresh(cx); })
              .child(this.busy ? "…" : String(closed.length)),
          ),
      )
      .when(!shut, (el) => el.child(
        div()
          .id("ses-search")
          .flex_none()
          .mx(10)
          .mb(6)
          .h(28)
          .px(8)
          .flex()
          .items_center()
          .rounded(7)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_key_down((e, cx) => {
            if (e.key === "escape") { this.input.set_value(""); this.filter = ""; cx.notify(); }
          })
          .child(Input.new(this.input).h_full().w_full().text_size(12).text_color(t.foreground)),
      ))
      .when(!shut, (el) => el.child(
        v_flex()
          .id("ses-list")
          .flex_1()
          .min_h(0)
          .px(8)
          .pb(8)
          .overflow_y_scrollbar()
          .when(Boolean(this.error), (el) => el.child(div().px(8).text_size(12).text_color(t.blocked).child(this.error)))
          .when(!this.error && !shown.length, (el) =>
            el.child(div().px(8).text_size(12).text_color(t.dim).child(this.list.length ? "No matching sessions." : "Loading…")))
          .children(shown.map(row))
          .when(hits.length > SHOWN, (el) =>
            el.child(div().px(8).pt(4).text_size(11).text_color(t.dim).child(`${hits.length - SHOWN} older — search to find them`))),
      ));
  }
}
