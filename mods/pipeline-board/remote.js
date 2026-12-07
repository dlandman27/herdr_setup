// The keyboard remote (keys.json, layout:pipeline): ⌘⌥←/→ move between the nav, the main page and the right
// panel, ⌘⌥↑/↓ through what's in the one you're in. The area you land on is outlined for a moment and takes the
// keyboard (a chat's message box, a web page, the nav's rows). Mixed into PipelineBoard by main.js.
// The copy hearing the key (the main board, or the drag strip while the board is hidden) sets shared
// "pipeline.zone"; each copy, drawing, takes the keyboard when that's newer than what it last took.
import { run, shared, setShared, props } from "herdr";
import { editLayout, hiveHidden, toggleHive } from "./main.js";
import { rightTabs, activeWeb } from "./righttabs.js";
import { openSession, archived } from "./sessions.js";

const ZONES = ["nav", "main", "right"];
// The frame each area's outline goes on, and what it has when not outlined.
const FRAMES = { nav: ["hive-card", null], main: ["work-stack", null], right: ["dock-card", { width: 1, color: "#ffffff0a" }] };
// A thin gold edge that dims and goes: [ms after the key, colour] (null: back to its own).
const STEPS = [[0, "#f2b33d8c"], [600, "#f2b33d40"], [1100, null]];

export const zoneNow = () => shared("pipeline.zone")?.zone ?? "main";

export const remoteMethods = {
  zoneKey(c) {
    const at = Date.now(), now = zoneNow();
    if (c === "zone-left" || c === "zone-right") {
      const zone = ZONES[Math.max(0, Math.min(ZONES.length - 1, ZONES.indexOf(now) + (c === "zone-left" ? -1 : 1)))];
      if (zone === "nav" && hiveHidden()) toggleHive();
      if (zone === "right" && !this.dockIsOpen()) setShared("pipeline.sideOp", { op: "toggle-right", at });
      // Leaving a web page: it gives the keyboard back to Herdr first.
      if (now === "right" && zone !== "right" && activeWeb()) { try { run("web.blur"); } catch {} }
      setShared("pipeline.zone", { zone, at });
      return this.zoneBorder(zone);
    }
    const d = c === "zone-up" ? -1 : 1;
    if (now === "nav") setShared("pipeline.navKey", { d, at });
    else if (now === "right") {
      const st = rightTabs(), n = st.tabs.length;
      if (n) this.selectTabN(((st.tabs.findIndex((t) => t.key === st.active) + d + n) % n) + 1);
      setShared("pipeline.zone", { zone: "right", at });
    } else if (now === "main" && shared("pipeline.sessSel")) {
      // The previous / next chat: the open ones (its tabs), or the Chats list when fewer are open.
      const open = shared("pipeline.sessOpen") ?? [];
      const list = open.length > 1 ? open : (this.sessions ?? []).filter((s) => !archived().has(s.id));
      const i = list.findIndex((s) => s.id === shared("pipeline.sessSel"));
      const next = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))];
      if (next) openSession(next);
      setShared("pipeline.zone", { zone: "main", at });
    }
    this.zoneBorder(now);
  },

  // The area's frame outlined in gold, then dimmed and cleared (STEPS); the next key starts it again.
  zoneBorder(zone) {
    const set = (lit, color) => editLayout((tree) => {
      const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);
      for (const [z, [id, own]] of Object.entries(FRAMES)) {
        const n = find(tree, id);
        if (!n) continue;
        if (lit === z) { n.border = { width: 1, color }; n.radius ??= 18; }
        else if (own) n.border = own;
        else delete n.border;
      }
    }).catch(() => null);
    set(zone, STEPS[0][1]);
    this.zoneLitT = STEPS.slice(1).map(([ms, color]) => this.renderCx?.timer.after(ms, () => set(color ? zone : null, color)));
  },

  // The nav's keyboard row (the sidebar copy): `this.navRows` ([{ id, go }], built by sidebar()), `this.navCur`
  // (the highlighted row's id; starts on the place you're in).
  navMove(d) {
    const rows = this.navRows ?? [];
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.id === this.navCur);
    if (i < 0) i = Math.max(0, rows.findIndex((r) => r.on));
    else i = Math.max(0, Math.min(rows.length - 1, i + d));
    this.navCur = rows[i].id;
  },
  // Plain ↑/↓, Enter and Esc while the nav has the keyboard.
  navKeyDown(e, cx) {
    if (props()?.part !== "sidebar" || !this.zoneFocus?.is_focused()) return;
    if (e.key === "up" || e.key === "down") this.navMove(e.key === "up" ? -1 : 1);
    else if (e.key === "enter") (this.navRows ?? []).find((r) => r.id === this.navCur)?.go();
    else if (e.key === "escape") setShared("pipeline.zone", { zone: "main", at: Date.now() });
    else return;
    cx.stop_propagation();
    cx.notify();
  },

  // Clicking into a chat's box counts as being in that area (quietly: nothing lights up or moves).
  zoneHere() {
    const part = props()?.part;
    const zone = part === "session" && props()?.side === "right" ? "right" : part === "main" ? "main" : null;
    if (zone && zoneNow() !== zone) setShared("pipeline.zone", { zone, at: Date.now(), quiet: true });
  },

  // A click into an area: it's the selected one now, lit for a moment when that's a change.
  zoneClick(zone) {
    if (zoneNow() === zone) return;
    setShared("pipeline.zone", { zone, at: Date.now(), quiet: true });
    this.zoneBorder(zone);
  },

  // Each copy, drawing: take the keyboard if the zone moved to the area this copy draws.
  zoneTake() {
    const z = shared("pipeline.zone");
    if (!z || z.at <= (this.zoneAt ?? this.bornAt ?? 0)) return;
    this.zoneAt = z.at;
    if (z.quiet) return;
    // Drawn again once the keyboard has moved (the nav's ring follows it).
    this.zoneRedraw = this.renderCx?.timer.after(30, (cx) => cx.notify());
    const part = props()?.part;
    if (z.zone === "right") {
      if (part === "session" && props()?.side === "right") this.sessReply?.focus?.();
      // A web tab: the panel's header copy (always drawn) hands the page the keyboard.
      else if (props()?.tabsBar && activeWeb()) { try { run("web.focus", { id: activeWeb() }); } catch {} }
    } else if (z.zone === "main" && part === "main") {
      if (this.currentView?.() === "bots" && shared("pipeline.sessSel") && this.sessReply?.focus) this.sessReply.focus();
      else this.zoneFocus?.focus();
    } else if (z.zone === "nav" && part === "sidebar") { this.zoneFocus?.focus(); this.navCur = null; this.navMove(0); }
  },
};
