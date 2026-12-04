// The right panel for agents (`hive panel`): the main board writes what's in it to
// ~/.claude/pipeline/panel/state.json whenever that changes, and does what's asked in the request
// files dropped in that folder (open a page, send a tab somewhere else, pick a tab, close one; back,
// forward and reload on the page showing). Mixed into PipelineBoard by main.js; only the main copy runs it.
import { exec, home, run, setShared, shared, watchFolder } from "herdr";
import * as fs from "fs/promises";
import { rightTabs, asUrl, webBlock, activeWeb } from "./righttabs.js";

export const PANEL = `${home()}/.claude/pipeline/panel`;
const STATE = `${PANEL}/state.json`;

const titleOf = (v) => v.title ?? v.agent?.who ?? v.page ?? v.kind;

export const panelCtlMethods = {
  // What's in the panel now, as agents see it: numbered tabs (1 = left), the active one's live
  // page for a web tab.
  panelState() {
    const st = rightTabs(), id = activeWeb(), web = id ? shared(`herdr.web.${id}`) : null;
    return {
      open: this.dockIsOpen(),
      tabs: st.tabs.map((t, i) => {
        const v = t.view ?? {}, on = t.key === st.active;
        const live = on && v.kind === "web" && web?.url ? web : null;
        return { n: i + 1, kind: v.kind, title: live?.title || titleOf(v), ...(v.kind === "web" ? { url: live?.url ?? v.url } : {}),
          ...(v.kind === "show" ? { show: v.id } : {}), ...(v.kind === "session" ? { session: v.id } : {}), active: on };
      }),
    };
  },

  // Written when it changes (checked as the board renders).
  publishPanel() {
    let st;
    try { st = this.panelState(); } catch { return; }
    const packed = JSON.stringify(st);
    if (packed === this.panelPacked) return;
    this.panelPacked = packed;
    // Through the shell: a mod may only write under its own folder.
    const body = JSON.stringify({ ...st, at: new Date().toISOString() }, null, 2);
    exec("/bin/sh", ["-c", 'mkdir -p "$0" && printf %s "$1" > "$0/state.json.tmp" && mv "$0/state.json.tmp" "$0/state.json"', PANEL, body]).catch(() => {});
  },

  watchPanel(cx) {
    cx.spawn(async (cx) => {
      try { await exec("/bin/mkdir", ["-p", PANEL]); } catch {}
      for (;;) {
        await this.panelRequests();
        cx.notify();
        try { await watchFolder(PANEL); } catch (e) { console.log(`[panel] watcher stopped: ${e?.message ?? e}`); return; }
      }
    });
  },

  // Each req-*.json, oldest first, done and deleted.
  async panelRequests() {
    let names = [];
    try { names = (await fs.readdir(PANEL)).filter((n) => n.startsWith("req-") && n.endsWith(".json")).sort(); } catch { return; }
    for (const n of names) {
      const path = `${PANEL}/${n}`;
      let r = null;
      try { r = JSON.parse(await fs.readFile(path, "utf8")); } catch {}
      try { await exec("/bin/rm", ["-f", path]); } catch {}
      if (r) { try { await this.panelDo(r); } catch (e) { console.log(`[panel] ${r.op}: ${e?.message ?? e}`); } }
    }
  },

  async panelDo(r) {
    const st = rightTabs();
    const tab = r.tab ? st.tabs[Number(r.tab) - 1] : st.tabs.find((t) => t.key === st.active);
    const url = r.url ? asUrl(r.url) ?? r.url : null;
    if (r.op === "look") return this.lookDo(r);
    if (r.op === "open" && url) {
      // Already open (same page, whatever its #part): that tab, not another copy.
      const page = (u) => String(u ?? "").split("#")[0];
      const have = st.tabs.find((t) => t.view?.kind === "web" && page(t.view.url) === page(url));
      if (have) return r.background ? null : this.selectTab(have.key);
      this.addTab({ kind: "web", url, n: Date.now() }, { background: Boolean(r.background) });
      return this.showRight();
    }
    if (r.op === "show") return this.showRight();
    if (r.op === "hide") return this.dockIsOpen() ? this.closeDock() : null;
    if (!tab) return;
    if (r.op === "select") return this.selectTab(tab.key);
    if (r.op === "close") return this.closeTab(tab.key);
    if (r.op === "go" && url) {
      // The page showing: Herdr takes it there (history kept). Another tab: it opens there when picked.
      if (tab.key === st.active && tab.view.kind === "web" && this.dockIsOpen()) return run("web.navigate", { id: webBlock(tab.view), url });
      // (A new page: its own block, made when it's picked.)
      const view = { kind: "web", url, n: Date.now() }, key = `web:${view.n}`;
      setShared("pipeline.rightTabs", { ...st, tabs: st.tabs.map((t) => (t.key === tab.key ? { ...t, key, view } : t)), active: key });
      return this.showRight();
    }
    if (["back", "forward", "reload"].includes(r.op) && tab.key === st.active && tab.view.kind === "web") return run(`web.${r.op}`, { id: webBlock(tab.view) });
  },
};
