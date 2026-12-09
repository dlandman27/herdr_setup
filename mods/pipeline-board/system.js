// The System page: the Mac's memory, CPU, disk and battery as tiles, then what's using the memory
// (apps summed with their helpers, each Claude session by its folder) with a Quit that asks first.
// It reads `sysstat` every 3 seconds, and only while the page is on screen.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, home, notify } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";

const SYSSTAT = `${home()}/.claude/pipeline/bin/sysstat`;
const EVERY = 3000, KEEP = 40; // a reading every 3 s; the CPU line keeps the last 2 minutes
// Never offered a Quit: Herdr (this app) and the system's own.
const NO_QUIT = new Set(["Herdr", "herdr-app", "kernel_task", "WindowServer", "launchd", "loginwindow"]);

const gb = (b) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`);
const ago = (s) => (s == null ? "" : s < 3600 ? `${Math.max(1, Math.round(s / 60))}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`);
const PRESSURE = { normal: ["Normal", O.ready], warning: ["Tight", O.validating], critical: ["Critical", O.failed] };

export const systemMethods = {
  // Reads now, then every 3 s; stops by itself once the page hasn't been drawn for a while.
  sysPoll(cx) {
    this.sysSeen = Date.now();
    if (this.sysT || !cx) return;
    const read = (cx) => cx.spawn(async (cx) => {
      const r = await exec(SYSSTAT, [], { timeout: 8000 }).catch(() => null);
      let d = null;
      try { d = JSON.parse(r?.stdout ?? ""); } catch {}
      if (!d) { this.sysErr = "Couldn't read the system's numbers."; cx.notify(); return; }
      this.sysErr = null; this.sys = d;
      this.sysCpu = [...(this.sysCpu ?? []), d.cpu?.busy ?? 0].slice(-KEEP);
      cx.notify();
    });
    read(cx);
    this.sysT = cx.timer.every(EVERY, (cx) => {
      if (Date.now() - (this.sysSeen ?? 0) > 2 * EVERY) { this.sysT?.cancel?.(); this.sysT = null; return; }
      read(cx);
    });
  },

  sysQuit(p, cx) {
    this.sysAsk = null;
    cx.spawn(async (cx) => {
      const r = await exec("kill", p.pids.map(String)).catch(() => null);
      if (r?.code !== 0) notify(`Couldn't quit ${p.name}`, { body: (r?.stderr ?? "").trim().slice(0, 140) || "It may belong to the system." });
      this.sysAsk = null; cx.notify();
    });
  },

  systemView() {
    this.sysPoll(this.renderCx);
    const d = this.sys;
    const narrow = this.narrow?.();
    const tile = (id, title, big, sub, extra = null) => v_flex().id(id).flex_1().min_w(narrow ? 140 : 180).p(14).gap(8)
      .rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge)
      .child(ui.label(title.toUpperCase()))
      .child(div().truncate().font_family(MONO).text_size(T.xl).text_color(O.fg).child(big))
      // Every tile has the same slots, so they're all one height: the bar or chart sits in a 28px slot
      // (empty on the tiles without one).
      .child(v_flex().h(28).flex_none().justify_end().when(Boolean(extra), (el) => el.child(extra)))
      .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(sub));
    let tiles = div();
    if (d) {
      const m = d.memory, [pl, pc] = PRESSURE[m.pressure] ?? PRESSURE.normal;
      const mem = tile("sys-mem", "Memory", `${gb(m.used)} / ${gb(m.total)}`,
        `Pressure ${pl}${m.swapUsed > 0 ? ` · swap ${gb(m.swapUsed)}` : ""}`,
        ui.progress("sys-mem-bar", Math.round((100 * m.used) / Math.max(1, m.total)), { color: pc }));
      // CPU: its use now, and a bar chart of the last two minutes.
      const hist = this.sysCpu ?? [];
      const spark = h_flex().h(28).gap(1).items_end()
        .children(Array.from({ length: KEEP }, (_, i) => {
          const v = hist[i - (KEEP - hist.length)];
          return div().flex_1().h(Math.max(1, Math.round(((v ?? 0) / 100) * 28))).rounded(1).bg(v == null ? O.fg + "0d" : O.working + "b3");
        }));
      const cpu = tile("sys-cpu", "CPU", `${Math.round(d.cpu.busy)}%`, `${d.cpu.cores} cores`, spark);
      const disk = d.disk ? tile("sys-disk", "Disk", `${gb(d.disk.free)} free`, `of ${gb(d.disk.total)}`,
        ui.progress("sys-disk-bar", Math.round((100 * d.disk.used) / Math.max(1, d.disk.total)), { color: d.disk.free < 20 * 2 ** 30 ? O.validating : O.fg + "99" })) : null;
      const b = d.battery;
      const batt = tile("sys-batt", b ? "Battery" : "Power", b ? `${b.pct}%` : "AC",
        `${b ? (b.ac ? (b.state === "charged" ? "Charged" : "Charging") : "On battery") : "Plugged in"} · up ${ago(d.uptime)}`);
      tiles = h_flex().w_full().gap(10).flex_wrap().children([mem, cpu, disk, batt].filter(Boolean));
    }
    // What's using it: biggest first; a Quit on each (a second click to be sure).
    const procs = d?.procs ?? [];
    const row = (p, i) => {
      const key = `${p.name}:${p.pids[0]}`, asking = this.sysAsk === key;
      const canQuit = !NO_QUIT.has(p.name);
      return h_flex().id(`sys-p-${i}`).w_full().h(40).px(10).gap(12).items_center().rounded(R.md).hover((st) => st.bg(O.hover))
        .child(div().w(18).flex_none().flex().items_center().justify_center()
          .child(svg(`mods/${p.kind === "claude" ? "pipeline-board/icons/chat" : p.kind === "app" ? "workspace-chrome/monitor" : "workspace-chrome/terminal"}.svg`).size(14).text_color(O.mutedFg)))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(O.fg).child(p.name))
        .when(p.pids.length > 1, (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(`${p.pids.length} processes`)))
        .child(div().w(52).flex_none().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(`${Math.round(p.cpu)}%`))
        .child(div().w(72).flex_none().font_family(MONO).text_size(T.sm).text_color(O.fg).child(gb(p.rss)))
        .child(div().w(40).flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).tooltip("Running for").child(ago(p.age)))
        .child(div().w(84).flex_none().flex().justify_end().when(canQuit, (el) => el.child(ui.button(`sys-q-${i}`, asking ? "Sure?" : "Quit",
          { variant: asking ? "destructive" : "ghost", size: "xs", onClick: (cx) => { if (asking) this.sysQuit(p, cx); else { this.sysAsk = key; cx.notify(); } } }))));
    };
    const list = v_flex().w_full().gap(2)
      .child(h_flex().w_full().px(10).pb(4).gap(12).text_size(T.xs).text_color(O.passive)
        .child(div().w(18).flex_none()).child(div().flex_1().child("WHAT'S USING IT"))
        .child(div().w(52).flex_none().child("CPU")).child(div().w(72).flex_none().child("MEMORY")).child(div().w(40).flex_none()).child(div().w(84).flex_none()))
      .children(procs.map(row));
    const body = v_flex().w_full().p(narrow ? 12 : 20).gap(20)
      .child(d ? tiles : div().text_size(T.sm).text_color(this.sysErr ? O.failed : O.mutedFg).child(this.sysErr ?? "Reading…"))
      .when(procs.length > 0, (el) => el.child(list));
    return div().flex_1().min_h(0).flex().flex_col().px(12).py(4)
      .child(v_flex().id("sys-panel").flex_1().min_h(0).w_full().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
        .child(v_flex().id("sys-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body)));
  },
};
