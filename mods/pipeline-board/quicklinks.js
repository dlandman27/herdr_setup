// Quick links: a few pinned web pages as small icons at the bottom of the nav (and down the rail); a
// click opens one in the right panel. + adds one (paste a URL); right-click an icon for its ×.
// Saved in shared "pipeline.quickLinks" (and localStorage, in case the shared copy is lost).
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { exec, home, shared, setShared } from "herdr";
import { O, T, R } from "./look.js";
import { openLink } from "./links.js";

const STARTERS = [
  { name: "Datadog", url: "https://app.datadoghq.com" },
  { name: "Prod admin", url: "https://prod.admin.chalkboard.io" },
];
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
// "prod.admin.chalkboard.io" → "Chalkboard"; "app.datadoghq.com" → "Datadoghq".
const nameOf = (url) => { const p = hostOf(url).split("."); const w = p.length > 1 ? p[p.length - 2] : p[0] ?? "Link"; return w.charAt(0).toUpperCase() + w.slice(1); };

export const quickLinksMethods = {
  qlList() {
    const s = shared("pipeline.quickLinks");
    if (Array.isArray(s)) return s;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("quickLinks") ?? "null"); } catch {}
    const list = Array.isArray(saved) ? saved : STARTERS;
    setShared("pipeline.quickLinks", list);
    return list;
  },
  qlSave(list) {
    setShared("pipeline.quickLinks", list);
    try { localStorage.setItem("quickLinks", JSON.stringify(list)); } catch {}
  },
  qlAdd(raw) {
    let url = String(raw ?? "").trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (!hostOf(url)) return;
    this.qlSave([...this.qlList().filter((l) => l.url !== url), { name: nameOf(url), url }]);
  },

  // The site's icon, downloaded once into the mod's avatars folder (image() only reads the app's own files).
  qlIcon(url) {
    const host = hostOf(url);
    if (!host) return null;
    const file = `fav-${host.replace(/[^\w.-]/g, "_")}.png`;
    this.qlFav ??= {};
    if (this.qlFav[file] === "ok") return `mods/pipeline-board/avatars/${file}`;
    if (!this.qlFav[file] && this.renderCx) {
      this.qlFav[file] = "busy";
      const path = `${home()}/.config/herdr-app/mods/pipeline-board/avatars/${file}`;
      const src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
      this.renderCx.spawn(async (cx) => {
        const r = await exec("sh", ["-c", 'mkdir -p "$(dirname "$1")"; [ -s "$1" ] || curl -sSL --max-time 15 -o "$1" "$2"; [ -s "$1" ]', "sh", path, src]).catch(() => ({ code: 1 }));
        this.qlFav[file] = r.code === 0 ? "ok" : "failed";
        cx.notify();
      });
    }
    return null;
  },

  // rail: a column of icons for the collapsed rail (no +: add them from the open nav).
  quickLinks(rail = false) {
    const list = this.qlList();
    const S = rail ? 40 : 30;
    const icon = (l, i) => {
      const pic = this.qlIcon(l.url), sure = this.qlSure === l.url;
      return div().id(`ql-${rail ? "r" : "n"}-${i}`).relative().size(S).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .hover((st) => st.bg(O.fg + "14")).tooltip(`${l.name} · right-click to remove`)
        .on_click((_e, cx) => { this.qlSure = null; openLink(l.url); cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.qlSure = sure ? null : l.url; cx.notify(); })
        .child(pic ? image(pic).size(16) : div().size(18).rounded(R.sm).bg(O.fg + "1f").flex().items_center().justify_center()
          .text_size(T.xs).font_semibold().text_color(O.fg + "cc").child(l.name.charAt(0)))
        .when(sure, (el) => el.child(div().id(`qlx-${rail ? "r" : "n"}-${i}`).absolute().top(-4).right(-4).size(16).rounded_full().bg(O.failed)
          .flex().items_center().justify_center().cursor_pointer().tooltip("Remove")
          .on_click((_e, cx) => { cx.stop_propagation(); this.qlSure = null; this.qlSave(this.qlList().filter((x) => x.url !== l.url)); cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(9).text_color("#ffffff"))));
    };
    if (rail) return list.length ? v_flex().flex_none().items_center().gap(2).children(list.map(icon)) : null;
    const plus = div().id("ql-add").size(S).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(O.fg + "14")).tooltip("Add a link")
      .on_click((_e, cx) => { this.qlAdding = !this.qlAdding; this.qlSure = null; cx.notify(); })
      .child(svg("mods/pipeline-board/icons/plus.svg").size(14).text_color(O.fg + "80"));
    if (this.qlAdding && !this.qlInput) {
      this.qlInput = InputState.new({ placeholder: "Paste a URL, then Enter" });
      this.qlInput.on("submit", (_e, cx) => { this.qlAdd(this.qlInput.value()); this.qlInput.set_value(""); this.qlAdding = false; cx.notify(); });
    }
    return v_flex().flex_none().gap(4)
      .child(h_flex().flex_wrap().gap(2).px(4).items_center().children(list.map(icon)).child(plus))
      .when(Boolean(this.qlAdding), (el) => el.child(h_flex().mx(4).h(32).px(10).items_center().rounded(R.md).bg(O.fg + "0d").border(1).border_color(O.cardEdge)
        .child(Input.new(this.qlInput).flex_1().h_full().text_size(T.sm).text_color(O.fg))));
  },
};
