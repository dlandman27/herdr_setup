// hive look on the board: points at something in the right panel and answers the agent that asked.
// A page: look-page.js runs in the web tab showing (Herdr's web.eval), which marks the quote and says
// whether it found it. Mixed into PipelineBoard by main.js; only the main copy runs it (panelctl.js).
import { exec, home, run, shared } from "herdr";
import { readFile } from "fs/promises";
import { activeWeb } from "./righttabs.js";
import { PANEL } from "./panelctl.js";

const PAGE_JS = `${home()}/.config/herdr-app/mods/pipeline-board/look-page.js`;
const pause = (ms) => exec("/bin/sleep", [String(ms / 1000)]).catch(() => {});

export const lookMethods = {
  // The agent's answer: panel/ans-<reply>.json (through the shell: a mod writes only in its own folder).
  lookAnswer(r, ok, msg) {
    if (!r.reply) return;
    const body = JSON.stringify({ ok, msg });
    return exec("/bin/sh", ["-c", 'printf %s "$1" > "$0.tmp" && mv "$0.tmp" "$0"', `${PANEL}/ans-${r.reply}.json`, body]).catch(() => {});
  },

  async lookDo(r) {
    // Lines of a file: the Code tab.
    if (r.path) {
      this.addTab({ kind: "code", path: r.path, from: r.from, to: r.to, n: Date.now() });
      await this.showRight();
      return this.lookAnswer(r, true, `showing ${r.path.split("/").pop()}:${r.from}${r.to !== r.from ? `-${r.to}` : ""}`);
    }
    if (!this.dockIsOpen()) await this.showRight();
    const id = activeWeb();
    if (!id) return this.lookAnswer(r, false, "no web page showing (hive panel open <url> first)");
    // A page still loading (just opened) gets up to 5s.
    for (let i = 0; i < 50 && shared(`herdr.web.${id}`)?.loading; i++) await pause(100);
    this.lookJs ??= await readFile(PAGE_JS, "utf8");
    const seq = Date.now();
    const args = r.clear ? "null, null" : `${JSON.stringify(r.quote)}, ${JSON.stringify(r.say ?? null)}`;
    run("web.eval", { id, js: `(${this.lookJs})(${args})`, seq });
    for (let i = 0; i < 30; i++) {
      await pause(100);
      const e = shared(`herdr.web.${id}.eval`);
      if (e?.seq !== seq) continue;
      if (!e.ok) return this.lookAnswer(r, false, `the page said no: ${e.error}`);
      return this.lookAnswer(r, e.value !== "not on the page", e.value === "not on the page" ? `not on the page: ${r.quote}` : e.value);
    }
    return this.lookAnswer(r, false, "the page didn't answer (is this Herdr new enough for web.eval?)");
  },
};
