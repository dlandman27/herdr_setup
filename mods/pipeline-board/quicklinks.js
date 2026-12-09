// Quick links: a few pinned web pages as tiles on the right panel's New tab page; a click opens one
// there. + adds one (paste a URL); right-click a tile for its ×.
// Saved in shared "pipeline.quickLinks" (and localStorage, in case the shared copy is lost).
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { exec, home, shared, setShared } from "herdr";
import { O, T, R, N as NEUTRAL } from "./look.js";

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

  // The New tab page's links: a tile each (the site's icon and its name), a click opens it in this tab
  // (`open`); + pastes a new one; right-click a tile for its ×.
  quickLinks(open) {
    const list = this.qlList();
    const tile = (id, face, label, tip, onClick) => this.pageItem(id, (cx) => { this.qlSure = null; onClick(cx); }, v_flex().id(id).relative().w(76).h(72).flex_none().gap(8).items_center().justify_center()
      .rounded(R.lg).cursor_pointer().hover((st) => st.bg(O.hover)).tooltip(tip)
      .on_click((_e, cx) => { this.qlSure = null; onClick(cx); cx.notify(); })
      .child(div().size(36).rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge).flex().items_center().justify_center().child(face))
      .child(div().max_w(72).truncate().text_size(T.xs).text_color(O.fg + "cc").child(label)));
    const link = (l, i) => {
      const pic = this.qlIcon(l.url), sure = this.qlSure === l.url;
      return tile(`ql-${i}`, pic ? image(pic).size(18) : div().text_size(T.sm).font_semibold().text_color(O.fg + "cc").child(l.name.charAt(0)),
        l.name, `${l.url.replace(/^https?:\/\//, "")} · right-click to remove`, () => open(l.url))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.qlSure = sure ? null : l.url; cx.notify(); })
        .when(sure, (el) => el.child(div().id(`qlx-${i}`).absolute().top(4).right(10).size(18).rounded_full().bg(O.failed)
          .flex().items_center().justify_center().cursor_pointer().tooltip("Remove")
          .on_click((_e, cx) => { cx.stop_propagation(); this.qlSure = null; this.qlSave(this.qlList().filter((x) => x.url !== l.url)); cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(10).text_color("#ffffff"))));
    };
    const plus = tile("ql-add", svg("mods/pipeline-board/icons/plus.svg").size(16).text_color(O.fg + "99"), "Add", "Add a link",
      () => { this.qlAdding = !this.qlAdding; });
    if (this.qlAdding && !this.qlInput) {
      this.qlInput = InputState.new({ placeholder: "Paste a URL, then Enter" });
      this.qlInput.on("submit", (_e, cx) => { this.qlAdd(this.qlInput.value()); this.qlInput.set_value(""); this.qlAdding = false; cx.notify(); });
    }
    return v_flex().w_full().gap(8)
      .child(h_flex().w_full().flex_wrap().gap(2).children(list.map(link)).child(plus))
      .when(Boolean(this.qlAdding), (el) => el.child(h_flex().h(36).px(12).items_center().rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge)
        .child(Input.new(this.qlInput).flex_1().h_full().text_size(T.sm).text_color(O.fg))));
  },
};
