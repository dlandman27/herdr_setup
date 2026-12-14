// The Projects place: a profile card per project, and Import from Linear.
// Mixed into PipelineBoard by main.js.
import { div, image, svg } from "gpui-kit";
import { MONO, N as NEUTRAL, O, R, T } from "./look.js";
import { Input, h_flex, v_flex } from "gpui-base";
import { exec, notify, setShared, shared, home } from "herdr";
import { projectSlug } from "./hive.js";
import * as ui from "./ui.js";
import { linearEmoji } from "./linear-icons.js";
import { BACKDROP_TINT, HIVE, LINEAR_KEYCHAIN, PIPE, openModal } from "./main.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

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
    if (removed && lead) exec(HC, ["kill", lead]).catch(() => null); // her work is done; the plan keeps her log
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["hive", removed ? "remove" : "restore", h?.project ?? name]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) notify({ title: removed ? "Couldn't archive it" : "Couldn't bring it back", body: (r.stderr || r.stdout || "").trim().split("\n").pop(), level: "error" });
      this.hivesSeen = Date.now();
      setShared("pipeline.hivesAt", this.hivesSeen);
      this.refreshPlans(cx);
    });
  },

  // Projects: a list like Linear's; New project and Import from Linear at the top. No page header.
  projectsView() {
    const side = shared("pipeline.side") ?? {};
    const narrow = this.narrow();
    // Linear's projects list: a header, then one 48px row per project (icon, name and its current
    // milestone, queen, priority, lead, target date, issues, progress). A click opens it.
    const cols = narrow ? { queen: 0, prio: 0, lead: 0, target: 0, issues: 0, prog: 72 } : { queen: 132, prio: 56, lead: 44, target: 88, issues: 52, prog: 84 };
    const cell = (w, el) => (w ? div().w(w).flex_none().flex().items_center().child(el) : null);
    const date = (d) => {
      if (!d) return "";
      // (Herdr's JS ignores toLocaleString's options, so the month is named here.)
      const x = new Date(`${d}T12:00:00`), mon = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[x.getMonth()];
      return x.getFullYear() === new Date().getFullYear() ? `${mon} ${x.getDate()}` : `${mon} ${x.getDate()}, ${x.getFullYear()}`;
    };
    // Linear's priority glyphs (Urgent is the filled one, in red).
    const prioGlyph = (label = "") => {
      const n = { Urgent: 1, High: 2, Medium: 3, Low: 4 }[label] ?? 0;
      return svg(`mods/pr-review/icons/priority-${n}.svg`).size(14).text_color(n === 1 ? "#f2994a" : O.mutedFg);
    };
    // The project's own Linear icon in its Linear colour, on a square tinted with it (as Linear lists them).
    const badge = (name) => {
      const li = this.linearIcon(name), color = /^#[0-9a-f]{6}$/i.test(li?.color ?? "") ? li.color : null;
      const emoji = linearEmoji(li?.icon);
      if (!li) return this.scopeCircle(22, name);
      return div().size(26).flex_none().rounded(R.sm).bg((color ?? NEUTRAL[700]) + "2d").flex().items_center().justify_center()
        .child(emoji ? div().text_size(14).child(emoji) : svg("mods/pr-review/icons/project.svg").size(15).text_color(color ?? O.mutedFg));
    };
    const avatar = (who) => {
      const n = who?.displayName ?? who?.name;
      if (!n) return div().size(18).rounded_full().border(1).border_color(O.passive);
      const pic = this.linAvatar(who?.avatarUrl);
      if (pic) return div().id(`pl-lead-${n}`).child(image(pic).size(18).rounded_full()).tooltip(n);
      const ini = n.split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
      return div().id(`pl-lead-${n}`).size(18).rounded_full().bg(NEUTRAL[700]).flex().items_center().justify_center().text_size(8).font_bold().text_color(O.fg).child(ini).tooltip(n);
    };
    const head = h_flex().h(32).px(12).gap(8).items_center().text_size(T.xs).font_medium().text_color(O.mutedFg).border_b(1).border_color(O.border)
      .child(div().flex_1().min_w(0).pl(34).child("Name"))
      .children([[cols.queen, "Queen"], [cols.prio, "Priority"], [cols.lead, "Lead"], [cols.target, "Target date"], [cols.issues, "Issues"], [cols.prog, "Status"]]
        .map(([w, l]) => cell(w, div().child(l))).filter(Boolean))
      .child(div().w(28).flex_none());
    const row = (p, last) => {
      const plan = this.plans[p.name], lp = this.linearProject(p.name) ?? {}, slug = projectSlug(p.name);
      const tint = BACKDROP_TINT[this.backdropOf(p.name)] ?? HIVE.honey;
      const cur = (plan?.milestones ?? []).filter((m) => /^M\d+/.test(m.name)).find((m) => m.done < m.total);
      const pct = Math.round(100 * (lp.progress ?? p.done / Math.max(1, p.total)));
      const leading = p.state === "leading";
      const confirm = this.pjConfirm === p.name;
      return ui.pageKb(`pl-${slug}`, () => this.go(p.name, "overview"), h_flex().id(`pl-${slug}`).h(48).px(12).gap(8).items_center().cursor_pointer().hover((st) => st.bg(O.hover))
        .when(!last, (el) => el.border_b(1).border_color(O.border))
        .on_click((_e, cx) => { this.go(p.name, "overview"); cx.notify(); })
        // Name: the project's circle, its name, then its current milestone and what's waiting on you.
        .child(h_flex().flex_1().min_w(0).gap(8).items_center()
          .child(badge(p.name))
          .child(div().min_w(0).truncate().text_size(T.base).font_medium().text_color(O.fg).child(p.name))
          .when(Boolean(cur) && !narrow, (el) => el.child(h_flex().flex_none().max_w(220).gap(5).px(6).h(20).items_center().rounded(R.sm).border(1).border_color(O.border)
            .child(div().size(7).flex_none().rounded(1).border(1).border_color(tint))
            .child(div().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(cur.name))))
          .when(p.needs > 0, (el) => el.child(div().flex_none().h(20).px(7).rounded_full().bg(O.needs).flex().items_center()
            .text_size(T.xs).font_bold().text_color("#ffffff").child(`${p.needs} waiting`))))
        .children([
          cell(cols.queen, h_flex().min_w(0).gap(6).items_center()
            .child(div().size(7).flex_none().rounded_full().bg(leading ? O.ready : O.passive))
            .child(div().min_w(0).truncate().text_size(T.sm).text_color(leading ? O.fg : O.mutedFg).child(p.queen ?? "No queen"))),
          cell(cols.prio, div().id(`pl-prio-${slug}`).child(prioGlyph(lp.priorityLabel)).tooltip(lp.priorityLabel || "No priority")),
          cell(cols.lead, avatar(lp.lead)),
          cell(cols.target, div().text_size(T.sm).text_color(O.mutedFg).child(date(lp.targetDate))),
          cell(cols.issues, div().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(String(p.total))),
          cell(cols.prog, h_flex().gap(6).items_center()
            .child(div().w(28).child(ui.progress(`plp-${slug}`, pct, { color: p.finished || pct >= 100 ? O.ready : tint, h: 4 })))
            .child(div().font_family(MONO).text_size(T.xs).text_color(O.fg).child(`${pct}%`))),
        ].filter(Boolean))
        // Archive (asks first), at the row's end.
        .when(confirm, (el) => el
          .child(ui.button(`pc-rm-no-${slug}`, "Cancel", { variant: "ghost", size: "xs", onClick: (cx) => { this.pjConfirm = null; cx.notify(); } }))
          .child(ui.button(`pc-rm-yes-${slug}`, "Archive", { variant: "default", size: "xs", onClick: (cx) => this.setRemoved(p.name, true, cx) })))
        .when(!confirm, (el) => el.child(div().id(`pc-rm-${slug}`).size(28).flex_none().rounded(R.md).flex().items_center().justify_center()
          .cursor_pointer().hover((st) => st.bg(O.muted)).tooltip(p.queen ? `Archive: off the board, and ${p.queen} stops` : "Archive: off the board")
          .on_click((_e, cx) => { cx.stop_propagation(); this.pjConfirm = p.name; cx.notify(); })
          .child(svg("mods/pipeline-board/icons/archive.svg").size(14).text_color(O.passive)))));
    };
    const removed = (this.hives ?? []).filter((h) => h.removed).map((h) => h.project);
    const gone = new Set(this.removedNames());
    const archOpen = Boolean(shared("pipeline.archivedOpen")); // hidden here at once; the shared list catches up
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
        .child(h_flex().relative().h(36).px(10).gap(8).items_center().rounded(R.md).bg(O.muted).border(1).border_color(O.border)
          .child(ui.focusRing(this.impSearch, R.md))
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
    // The panel's own top bar: "Projects" on the left, Import from Linear and New project on the right, a line under it.
    const bar = h_flex().flex_none().h(48).px(14).gap(8).items_center().border_b(1).border_color(O.border)
      .child(div().flex_1().text_size(T.md).font_semibold().text_color(O.fg).child("Projects"))
      .child(ui.button("pj-import", "Import from Linear", { variant: "secondary", size: "xs",
        onClick: (cx) => { this.importOpen = true; this.loadLinearProjects(cx); this.impSearch?.focus?.(); cx.notify(); } }))
      .child(ui.button("pj-new", "＋ New project", { variant: "default", size: "xs",
        onClick: () => openModal({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 440, props: { newHive: true } }) }));
    return v_flex().flex_1().min_h(0).pt(4).relative()
      // One panel the page's full height: its bar and column header stay put, the rows (and Archived) scroll in it.
      .child(div().flex_1().min_h(0).flex().flex_col().px(12).pb(4).child((() => {
        const list = (side.projects ?? []).filter((p) => !gone.has(p.name));
        return v_flex().flex_1().min_h(0).w_full().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
          .child(bar)
          .child(head.flex_none())
          .child(v_flex().id("pj-scroll").flex_1().min_h(0).overflow_y_scrollbar()
            .when(!list.length, (el) => el.child(div().p(16).text_size(T.sm).text_color(O.passive).child("No projects. Start one, or import one from Linear.")))
            .children(list.map((p, i) => row(p, false)))
            // Archived projects: a fold (shut to start, kept across restarts), each with Bring back.
            .when(removed.length > 0, (el) => el.child(v_flex().w_full().p(8).gap(4)
              .child(h_flex().id("pj-archived").px(8).py(6).gap(6).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
                .on_click((_e, cx) => { setShared("pipeline.archivedOpen", !archOpen); cx.notify(); })
                .child(svg(`mods/workspace-chrome/chevron-${archOpen ? "down" : "right"}.svg`).size(12).flex_none().text_color(O.passive))
                .child(ui.label("ARCHIVED"))
                .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(removed.length))))
              .when(archOpen, (el) => el.children(removed.map((n) => h_flex().id(`pj-arch-${projectSlug(n)}`).h(44).px(8).gap(10).items_center().rounded(R.md)
                .hover((st) => st.bg(O.hover))
                .child(badge(n))
                .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(O.mutedFg).child(n))
                .child(ui.button(`pc-back-${projectSlug(n)}`, "Bring back", { variant: "secondary", size: "xs", onClick: (cx) => this.setRemoved(n, false, cx) }))))))));
      })()))
      .children([importModal].filter(Boolean));
  },
};
