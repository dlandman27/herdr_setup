// The Projects place: a profile card per project, and Import from Linear.
// Mixed into PipelineBoard by main.js.
import { div, image, svg } from "gpui-kit";
import { MONO, N as NEUTRAL, O, R, T } from "./look.js";
import { Input, h_flex, v_flex } from "gpui-base";
import { exec, notify, setShared, shared } from "herdr";
import { projectSlug } from "./hive.js";
import * as ui from "./ui.js";
import { linearEmoji } from "./linear-icons.js";
import { BACKDROP_TINT, HIVE, LINEAR_KEYCHAIN, PIPE, SOLIDS, openModal, queenIcon } from "./main.js";

const PROJECT_WIDTHS = [440, 480, 520, 560, 600, 640]; // project card widths with banners (backdrops/banners.py)

export const projectsMethods = {
  // Projects: a card per project (its backdrop, progress, queen, what's waiting); a click opens it.
  // Linear's projects that aren't boards yet, for Import (fetched when the menu opens).
  loadLinearProjects(cx) {
    if (this.linImportBusy) return;
    this.linImportBusy = true;
    cx.spawn(async (cx) => {
      try {
        if (!this.key) this.key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
        const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: this.key },
          body: JSON.stringify({ query: "{ projects(first: 100, orderBy: updatedAt) { nodes { name icon color completedAt canceledAt progress targetDate lead { name } } } }" }) });
        const j = await res.json();
        const have = new Set(this.hiveNames());
        this.linImport = (j.data?.projects?.nodes ?? []).filter((p) => !p.completedAt && !p.canceledAt && !have.has(p.name));
        this.linImportError = j.errors?.[0]?.message ?? null;
      } catch (e) { this.linImportError = String(e?.message ?? e); }
      this.linImportBusy = false;
      cx.notify();
    });
  },

  importProject(name, cx) {
    this.importing = name;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["hive", "import", name]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.importing = null;
      this.importOpen = false;
      if (r.code !== 0) notify({ title: "Couldn't import it", body: (r.stderr || r.stdout || "").trim().split("\n").pop(), level: "error" });
      this.refreshPlans(cx);
      cx.notify();
    });
  },

  // Archive a project (`pipe hive remove`: off the board, its queen ended; nothing is deleted) or bring it back.
  setRemoved(name, removed, cx) {
    this.pjConfirm = null;
    const h = (this.hives ?? []).find((x) => x.project === name || x.linear === name);
    if (h) h.removed = removed ? "now" : null;
    else if (removed) this.hives = [...(this.hives ?? []), { project: name, removed: "now" }];
    const lead = this.plans[name]?.lead;
    if (removed && lead) exec("hc", ["kill", lead]).catch(() => null); // her work is done; the plan keeps her log
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["hive", removed ? "remove" : "restore", h?.project ?? name]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) notify({ title: removed ? "Couldn't archive it" : "Couldn't bring it back", body: (r.stderr || r.stdout || "").trim().split("\n").pop(), level: "error" });
      this.hivesSeen = Date.now();
      setShared("pipeline.hivesAt", this.hivesSeen);
      this.refreshPlans(cx);
    });
  },

  // Projects: big cards (backdrop strip, name, where it's at, progress, what's moving, queen); New
  // project and Import from Linear at the top. No page header.
  projectsView() {
    const side = shared("pipeline.side") ?? {};
    const cards = this.cards();
    const narrow = this.narrow();
    // Each project as a profile card, like the assistants': its backdrop as a banner, its queen in a
    // round avatar over the banner's edge, name and where it's at, the queen's state and a chat with her,
    // progress by milestone, then Done / Moving / Waiting. Every card the same size; a click opens it.
    // Two cards to a row: the widest card (in steps of 40, the banner sizes there are) that fits twice.
    const gap = 16, room = (this.cw() - 2 * (narrow ? 12 : 20) - gap) / 2;
    const W = [...PROJECT_WIDTHS].reverse().find((w) => w <= room) ?? PROJECT_WIDTHS[0], H = 430, AV = 96;
    const card = (p) => {
      const plan = this.plans[p.name], bd = this.backdropOf(p.name), tint = BACKDROP_TINT[bd] ?? HIVE.honey;
      const ms = (plan?.milestones ?? []).filter((m) => /^M\d+/.test(m.name));
      const cur = ms.find((m) => m.done < m.total);
      const mine = cards.filter((c) => c.project === p.name);
      const moving = mine.filter((c) => ["build", "alpha", "beta"].includes(c.phase)).length;
      const leading = p.state === "leading";
      const where = cur ? `On ${cur.name}` : p.finished ? "Done" : plan?.phase === "building" ? "Building" : `Planning · ${plan?.phase ?? ""}`;
      const stat = (n, label, color = O.fg) => v_flex().flex_1().gap(2).child(div().text_size(T.xl).font_medium().text_color(color).child(String(n))).child(div().text_size(T.xs).text_color(O.mutedFg).child(label));
      const bw = narrow ? null : W - 16;
      const banner = SOLIDS[bd] || narrow ? div().h(120).w_full().rounded_t(16).bg(SOLIDS[bd] ?? tint + "55")
        : image(`mods/pipeline-board/backdrops/${bd}-banner-${bw}.png`).w(bw).h(120).flex_none();
      const avatar = div().absolute().left(24).top(8 + 120 - AV / 2 - 4).size(AV + 8).rounded_full().bg(NEUTRAL[900]).flex().items_center().justify_center()
        .child(div().size(AV).rounded_full().overflow_hidden().bg(tint + "33").flex().items_center().justify_center()
          .child(p.queen ? queenIcon(p.queen, AV - 14, leading ? "working" : "off") : this.scopeCircle(AV - 20, p.name)));
      const chatQueen = plan?.lead ? () => this.openCenter({ key: `q-${projectSlug(p.name)}`, project: p.name, role: "queen", who: plan.queen, queen: plan.queen, addr: plan.lead }) : null;
      return v_flex().id(`pc-${projectSlug(p.name)}`).relative().when(!narrow, (el) => el.w(W)).when(narrow, (el) => el.w_full()).h(H).flex_none().overflow_hidden()
        .p(8).rounded(22).bg(O.fg + "0d").border(1).border_color(O.cardEdge).shadow_sm().cursor_pointer().hover((st) => st.border_color(tint + "66"))
        .on_click((_e, cx) => { this.go(p.name, "overview"); cx.notify(); })
        .child(banner)
        .child(v_flex().relative().flex_1().min_h(0).overflow_hidden().px(16).pt(60).pb(16).gap(14).rounded_b(16).bg(NEUTRAL[900])
          // Waiting on you, top right (beside the avatar's overhang).
          .when(p.needs > 0, (el) => el.child(h_flex().absolute().top(12).right(16).h(24).px(9).gap(5).rounded_full().bg(O.needs).items_center()
            .text_size(T.sm).font_bold().text_color("#ffffff").child(`${p.needs} waiting on you`)))
          .child(h_flex().gap(10).items_center()
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(div().truncate().text_size(T.xl).font_semibold().text_color(O.fg).child(p.name.split(":")[0]))
              .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(`${where}${p.queen ? ` · led by ${p.queen}` : ""}`)))
            .when(this.pjConfirm === p.name, (el) => el
              .child(ui.button(`pc-rm-no-${projectSlug(p.name)}`, "Cancel", { variant: "ghost", size: "xs", onClick: (cx) => { this.pjConfirm = null; cx.notify(); } }))
              .child(ui.button(`pc-rm-yes-${projectSlug(p.name)}`, "Archive", { variant: "default", size: "xs", onClick: (cx) => this.setRemoved(p.name, true, cx) })))
            .when(this.pjConfirm !== p.name, (el) => el
            .child(h_flex().h(32).px(12).gap(6).flex_none().items_center().rounded(R.md).text_size(T.sm).font_medium()
              .bg((leading ? O.ready : O.passive) + "26").text_color(leading ? O.ready : O.mutedFg)
              .child(div().size(7).rounded_full().bg(leading ? O.ready : O.passive))
              .child(leading ? "Leading" : p.state === "paused" ? "Paused" : "No queen"))
            .child(div().id(`pc-chat-${projectSlug(p.name)}`).size(32).flex_none().rounded(R.md).border(1).border_color(O.input).flex().items_center().justify_center()
              .when(Boolean(chatQueen), (el) => el.cursor_pointer().hover((st) => st.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); chatQueen(); }))
              .when(!chatQueen, (el) => el.opacity(0.4)).tooltip(chatQueen ? `Chat with ${plan.queen}` : "No queen running")
              .child(svg("mods/pipeline-board/icons/chat.svg").size(15).text_color(O.fg)))
            .child(div().id(`pc-rm-${projectSlug(p.name)}`).size(32).flex_none().rounded(R.md).border(1).border_color(O.input).flex().items_center().justify_center()
              .cursor_pointer().hover((st) => st.bg(O.hover)).tooltip(p.queen ? `Archive: off the board, and ${p.queen} stops` : "Archive: off the board")
              .on_click((_e, cx) => { cx.stop_propagation(); this.pjConfirm = p.name; cx.notify(); })
              .child(svg("mods/pipeline-board/icons/archive.svg").size(15).text_color(O.mutedFg)))))
          // Progress: the bar, then each milestone as a segment (done, current, to come).
          .child(v_flex().gap(6)
            .child(h_flex().text_size(T.sm).font_semibold().text_color(O.fg).child(div().flex_1().child("Progress"))
              .child(div().font_family(MONO).text_size(T.xs).font_normal().text_color(O.mutedFg).child(`${Math.round(100 * p.done / Math.max(1, p.total))}%`)))
            .child(ui.progress(`pcp-${projectSlug(p.name)}`, 100 * p.done / Math.max(1, p.total), { color: p.finished ? O.ready : tint, h: 6 }))
            .when(ms.length > 0, (el) => el.child(h_flex().gap(4).children(ms.map((m, i) => div().id(`pcm-${projectSlug(p.name)}-${i}`).flex_1().h(4).rounded_full()
              .bg(m.done >= m.total ? O.ready : m === cur ? tint : NEUTRAL[700]).tooltip(`${m.name} · ${m.done}/${m.total}`))))))
          .child(div().flex_1())
          .child(h_flex().child(stat(`${p.done}/${p.total}`, "Done")).child(stat(moving, "Moving")).child(stat(p.needs ?? 0, "Waiting on you", p.needs ? O.needs : O.fg))))
        .child(avatar);
    };
    const removed = (this.hives ?? []).filter((h) => h.removed).map((h) => h.project);
    const gone = new Set(this.removedNames());
    const archOpen = Boolean(shared("pipeline.archivedOpen")); // hidden here at once; the shared list catches up
    const loose = cards.filter((c) => !c.project && c.phase !== "shipped").length;
    // Import from Linear: a modal in the middle of the page with a search box over Linear's open projects.
    const q = (this.impSearch?.value() ?? "").trim().toLowerCase();
    const found = (this.linImport ?? []).filter((lp) => !q || lp.name.toLowerCase().includes(q) || (lp.lead?.name ?? "").toLowerCase().includes(q));
    const close = (cx) => { this.importOpen = false; this.impSearch?.set_value?.(""); cx.notify(); };
    const cover = div().id("imp-cover").absolute().top(0).left(0).size_full().bg("#00000080")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); close(cx); });
    const importModal = !this.importOpen ? null : div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
      .child(typeof cover.occlude === "function" ? cover.occlude() : cover)
      .child(v_flex().id("imp-modal").w(narrow ? 340 : 520).h(520).p(16).gap(12).rounded(R.lg).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(h_flex().items_center().gap(8)
          .child(svg("mods/pr-review/icons/linear.svg").size(16).text_color("#5E6AD2"))
          .child(div().flex_1().text_size(T.lg).font_semibold().text_color(O.fg).child("Import from Linear"))
          .child(ui.button("imp-close", "Close", { variant: "ghost", size: "xs", onClick: (cx) => close(cx) })))
        .child(h_flex().h(36).px(10).gap(8).items_center().rounded(R.md).bg(O.muted).border(1).border_color(O.border)
          .child(svg("mods/workspace-chrome/search.svg").size(14).flex_none().text_color(O.mutedFg))
          .child(div().flex_1().child(Input.new(this.impSearch).w_full())))
        .child(div().id("imp-list").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().gap(2)
          .when(this.linImportBusy, (el) => el.child(div().px(8).py(6).text_size(T.sm).text_color(O.mutedFg).child("Reading Linear…")))
          .when(Boolean(this.linImportError), (el) => el.child(div().px(8).py(6).text_size(T.sm).text_color(O.failed).child(this.linImportError)))
          .when(!this.linImportBusy && !found.length && !this.linImportError, (el) => el.child(div().px(8).py(6).text_size(T.sm).text_color(O.mutedFg)
            .child(q ? "No open Linear project matches." : "Every open Linear project is already here.")))
          .children(found.map((lp) => h_flex().id(`imp-${projectSlug(lp.name)}`).h(46).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
            .hover((st) => st.bg(O.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); if (!this.importing) this.importProject(lp.name, cx); })
            .child(div().size(26).flex_none().rounded_full().flex().items_center().justify_center().bg(lp.color ?? NEUTRAL[700])
              .child(linearEmoji(lp.icon) ? div().text_size(14).child(linearEmoji(lp.icon)) : svg("mods/pr-review/icons/project.svg").size(12).text_color("#ffffff")))
            .child(v_flex().flex_1().min_w(0)
              .child(div().truncate().text_size(T.base).text_color(O.fg).child(lp.name))
              .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(`${Math.round(100 * (lp.progress ?? 0))}%${lp.lead ? ` · ${lp.lead.name}` : ""}${lp.targetDate ? ` · ${lp.targetDate}` : ""}`)))
            .child(div().flex_none().text_size(T.sm).text_color(O.working).child(this.importing === lp.name ? "Importing…" : "Import")))))));
    return v_flex().flex_1().min_h(0).pt(12).relative()
      .child(h_flex().flex_none().px(narrow ? 12 : 20).pb(12).gap(8).items_center()
        .child(div().flex_1())
        .child(ui.button("pj-import", "Import from Linear", { variant: "secondary", size: "xs",
          onClick: (cx) => { this.importOpen = true; this.loadLinearProjects(cx); this.impSearch?.focus?.(); cx.notify(); } }))
        .child(ui.button("pj-new", "＋ New project", { variant: "default", size: "xs",
          onClick: () => openModal({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 440, props: { newHive: true } }) })))
      .child(v_flex().id("pj-scroll").flex_1().min_h(0).px(narrow ? 12 : 20).pb(132).overflow_y_scrollbar()
        .child(h_flex().flex_wrap().gap(gap).items_start()
          .children((side.projects ?? []).filter((p) => !gone.has(p.name)).map(card))
          .child(v_flex().id("pc-unsorted").when(!narrow, (el) => el.w(W)).when(narrow, (el) => el.w_full()).p(20).gap(6).rounded(R.lg)
            .bg(NEUTRAL[900] + "cc").border(1).border_color(O.cardEdge).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]))
            .on_click((_e, cx) => { this.go("unsorted", "board"); cx.notify(); })
            .child(div().text_size(T.lg).font_semibold().text_color(O.fg).child("No project"))
            .child(div().text_size(T.sm).text_color(O.mutedFg).child(`${loose} ticket${loose === 1 ? "" : "s"} outside a project`))))
          // Archived projects: a fold (shut to start, kept across restarts), each with Bring back.
          .when(removed.length > 0, (el) => el.child(v_flex().w_full().pt(20).gap(4)
            .child(h_flex().id("pj-archived").px(10).py(6).gap(6).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
              .on_click((_e, cx) => { setShared("pipeline.archivedOpen", !archOpen); cx.notify(); })
              .child(svg(`mods/workspace-chrome/chevron-${archOpen ? "down" : "right"}.svg`).size(12).flex_none().text_color(O.passive))
              .child(ui.label("ARCHIVED"))
              .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(removed.length))))
            .when(archOpen, (el) => el.children(removed.map((n) => h_flex().id(`pj-arch-${projectSlug(n)}`).h(44).px(10).gap(10).items_center().rounded(R.md)
              .bg(NEUTRAL[900] + "cc").border(1).border_color(O.cardEdge)
              .child(this.scopeCircle(22, n))
              .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(O.fg).child(n.split(":")[0]))
              .child(ui.button(`pc-back-${projectSlug(n)}`, "Bring back", { variant: "secondary", size: "xs", onClick: (cx) => this.setRemoved(n, false, cx) }))))))))
      .children([importModal].filter(Boolean));
  },
};
