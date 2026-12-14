// The Assistants place (all → assistants): the work bots' cards, their side page and runs, plus
// reading assistants.json and starting a bot on its schedule. Mixed into PipelineBoard by main.js.
import { div, image, svg } from "gpui-kit";
import { JOB_COLOR, MONO, N as NEUTRAL, O, R, T } from "./look.js";
import { h_flex, v_flex } from "gpui-base";
import { exec, home, notify, setShared, shared, terminals } from "herdr";
import { navRow, navTitle, navMeta, navList, navNote } from "./navlist.js";
import * as fs from "fs/promises";
import * as ui from "./ui.js";
import { blob } from "./blob.js";
import { openSession } from "./sessions.js";
import { BOT, ROOT, WORK, ymd } from "./main.js";
import { openLink } from "./links.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

const AS_CARD = { w: 440, h: 470 }; // every assistant card the same size (the new-assistant card too)
// An assistant's name: what it does ("Standup Bot"); its character only draws its face.
const asName = (a) => a.label ?? `${a.title} Bot`;

// "Wed, Dec 3, 9:05 AM": Herdr's JS ignores toLocaleString's options, so dates are built by hand.
const stamp = (t) => {
  const d = new Date(t);
  if (isNaN(d)) return "";
  const h = d.getHours() % 12 || 12, m = String(d.getMinutes()).padStart(2, "0");
  return `${"Sun Mon Tue Wed Thu Fri Sat".split(" ")[d.getDay()]}, ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()]} ${d.getDate()}, ${h}:${m} ${d.getHours() < 12 ? "AM" : "PM"}`;
};

export const assistantsMethods = {
  // Work assistants (pipeline/assistants.json): each on its schedule, once a day, by the chores copy.
  // Their result files feed the Assistants page.
  readStandup(cx) {
    cx.spawn(async (cx) => {
      try { this.assistants = JSON.parse(await fs.readFile(`${ROOT}/assistants.json`, "utf8")).assistants ?? []; } catch { this.assistants = []; }
      this.asResults ??= {};
      this.asRuns ??= {};
      for (const a of this.assistants) {
        try { this.asResults[a.name] = JSON.parse(await fs.readFile(`${ROOT}/${a.result}`, "utf8")); } catch { this.asResults[a.name] = null; }
        this.asRuns[a.name] = await this.loadRuns(a.name);
        // A result we haven't filed yet: add it to the run it belongs to (the latest started), or as its own.
        const r = this.asResults[a.name];
        if (this.owner && r?.at && !this.asRuns[a.name].some((x) => x.result?.at === r.at)) {
          const runs = this.asRuns[a.name];
          const open = runs.find((x) => !x.result);
          if (open) open.result = r; else runs.unshift({ started: r.at, by: "unknown", result: r });
          await this.saveRuns(a.name, runs);
        }
      }
      this.standup = this.asResults.standup ?? null;
      const now = new Date(), today = ymd(now), mins = now.getHours() * 60 + now.getMinutes();
      const hm = (x) => { const [h, m] = String(x).split(":").map(Number); return h * 60 + (m || 0); };
      for (const a of this.assistants) {
        const sc = a.schedule;
        if (!this.owner || !sc) continue;
        const due = (sc.days ?? [1, 2, 3, 4, 5]).includes(now.getDay()) && mins >= hm(sc.after) && mins < hm(sc.until ?? "23:59");
        let tried = null;
        try { tried = localStorage.getItem(`asTried:${a.name}`); } catch {}
        if (due && this.asResults[a.name]?.date !== today && tried !== today) {
          try { localStorage.setItem(`asTried:${a.name}`, today); } catch {}
          this.runAssistant(a);
        }
        // Tell Dylan once when a run lands a draft.
        const key = `${a.name}:${this.asResults[a.name]?.at}`;
        let told = null;
        try { told = localStorage.getItem(`asTold:${a.name}`); } catch {}
        if (this.asResults[a.name]?.status === "drafted" && this.asResults[a.name]?.date === today && told !== key) {
          try { localStorage.setItem(`asTold:${a.name}`, key); } catch {}
          const body = String(this.asResults[a.name].text ?? "").slice(0, 200);
          notify({ title: `${a.title} ready`, body, level: "info", timeout: 60000 });
          exec("osascript", ["-e", `display notification ${JSON.stringify(body)} with title ${JSON.stringify(`${a.title} ready`)} sound name "Glass"`]);
        }
      }
      cx.notify();
    });
  },

  runAssistant(a, by = "schedule") {
    const today = ymd();
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    return exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `${a.name}-${today}-${Date.now() % 10000}`.slice(0, 32), "--cwd", WORK, ...shell, ...BOT, a.run])
      .then(async (r) => {
        let addr = null;
        try { addr = JSON.parse(r.stdout).address; } catch {}
        const runs = await this.loadRuns(a.name);
        runs.unshift({ started: new Date().toISOString(), by, addr, error: r.code === 0 ? null : (r.stderr || r.stdout || "").trim().slice(0, 200) });
        await this.saveRuns(a.name, runs);
        this.asRuns[a.name] = runs;
        return r;
      });
  },

  async loadRuns(name) {
    try { return JSON.parse(await fs.readFile(`${ROOT}/assistant-runs/${name}.json`, "utf8")); } catch { return []; }
  },

  async saveRuns(name, runs) {
    try { await fs.mkdir(`${ROOT}/assistant-runs`, { recursive: true }); } catch {}
    try { await fs.writeFile(`${ROOT}/assistant-runs/${name}.json`, JSON.stringify(runs.slice(0, 40), null, 2)); } catch {}
  },

  // An assistant as a face: its character's, else a robot in the assistants' pink.
  asFace(a, size) {
    return blob(a.character ?? a.name, "working", size, "assistant");
  },

  // An assistant's profile card (the Assistants grid, and the left of its own page): a banner in the
  // assistant colour, its face in a round avatar over the banner's edge, name and handle, Run now and
  // its latest chat, About, then three numbers. (A portrait image, if it has one: a.portrait under the
  // mod; else its drawn face.)
    // Each assistant as a profile card: a banner in the assistant colour, its face in a round avatar
    // over the banner's edge, name and handle, Run now and its latest chat, About, then three numbers.
    // (A portrait image, if the assistant has one: a.portrait, a path under the mod; else its drawn face.)
  assistantCard(a, { page = false, selected = false } = {}) {
    const live = terminals().filter((x) => x.state === "live");
    const tint = JOB_COLOR.assistant;
    const W = AS_CARD.w, H = AS_CARD.h;
    {
      const r = this.asResults?.[a.name], runs = this.asRuns?.[a.name] ?? [];
      const run = live.find((x) => String(x.name ?? "").startsWith(`${a.name}-`));
      const lastChat = runs.find((x) => x.addr && live.some((t) => t.address === x.addr));
      const drafted = runs.filter((x) => x.result?.status === "drafted").length;
      const last = runs[0]?.started ? new Date(runs[0].started) : null;
      const lastLabel = !last ? "—" : last.toDateString() === new Date().toDateString() ? "Today" : last.toLocaleDateString([], { month: "short", day: "numeric" });
      const stat = (n, label) => v_flex().flex_1().gap(2).child(div().text_size(T.xl).font_medium().text_color(O.fg).child(String(n))).child(div().text_size(T.xs).text_color(O.mutedFg).child(label));
      const AV = 96;
      // Drawn last (on top of the panel below the banner), straddling the banner's bottom edge.
      const avatar = div().absolute().left(24).top(8 + 120 - AV / 2 - 4).size(AV + 8).rounded_full().bg(NEUTRAL[900]).flex().items_center().justify_center()
        .child(div().size(AV).rounded_full().overflow_hidden().bg(tint + "33").flex().items_center().justify_center()
          .child(a.portrait ? image(`mods/pipeline-board/${a.portrait}`).size(AV) : this.asFace(a, AV - 12)));
      // (A card joins the page's keyboard walk: Enter opens or shuts it.)
      return ui.pageKb(`as-${a.name}`, page ? null : (cx) => { if (this.asOpen === a.name) this.closeAs(cx); else { this.asOpen = a.name; cx.notify(); } }, v_flex().id(`as-${a.name}`).relative().w(W).h(H).flex_none().overflow_hidden().p(8).rounded(R.lg).bg(O.fg + "0d").border(1).border_color(O.cardEdge).shadow_sm()
        .when(selected, (el) => el.border_2().border_color(tint + "cc"))
        .when(!page, (el) => el.cursor_pointer().when(!selected, (e2) => e2.hover((st) => st.border_color(tint + "66")))
          .on_click((_e, cx) => { if (this.asOpen === a.name) this.closeAs(cx); else { this.asOpen = a.name; cx.notify(); } }))
        // The banner, the avatar over its bottom edge.
        // (Corners baked into the picture: Herdr clips pictures to rectangles, not to rounded boxes.)
        .child(image("mods/pipeline-board/backdrops/sunset-banner-424.png").w(W - 16).h(120).flex_none())
        .child(v_flex().relative().flex_1().min_h(0).overflow_hidden().px(16).pt(60).pb(16).gap(14).rounded_b(R.sm).bg(NEUTRAL[900])
          // Details, top right (beside the avatar's overhang); the name starts below the avatar.
          // (Its details open beside it: a click on the card.)
          .child(h_flex().gap(10).items_center()
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(h_flex().gap(6).items_center()
                .child(div().truncate().text_size(T.xl).font_semibold().text_color(O.fg).child(asName(a)))
                .child(div().size(16).flex_none().rounded_full().bg(O.working).flex().items_center().justify_center().text_size(10).font_bold().text_color("#ffffff").child("✓")))
              .child(div().text_size(T.sm).text_color(O.mutedFg).child(`@${a.name}`)))
            .child(run ? h_flex().h(32).px(12).gap(6).items_center().rounded(R.md).bg(O.working + "26").text_size(T.sm).font_medium().text_color(O.working).child(div().size(7).rounded_full().bg(O.working)).child("Running")
              : h_flex().id(`as-run-${a.name}`).h(32).px(14).gap(6).items_center().rounded(R.md).bg(O.fg).text_color(NEUTRAL[950]).text_size(T.sm).font_semibold().cursor_pointer().shadow_sm()
                .hover((st) => st.opacity(0.9)).on_click((_e, cx) => { cx.stop_propagation(); this.runAssistant(a, "dylan").then(() => cx.notify()); }).child("▶").child("Run now"))
            .child(div().id(`as-chat-${a.name}`).size(32).flex_none().rounded(R.md).border(1).border_color(O.input).flex().items_center().justify_center()
              .when(Boolean(lastChat), (el) => el.cursor_pointer().hover((st) => st.bg(O.hover))
                .on_click((_e, cx) => { cx.stop_propagation(); this.popChat({ addr: lastChat.addr, role: "assistant", who: asName(a), robot: a.character, ticket: a.title, project: null }); }))
              .when(!lastChat, (el) => el.opacity(0.4)).tooltip(lastChat ? "Open its chat" : "No run open")
              .child(svg("mods/pipeline-board/icons/chat.svg").size(15).text_color(O.fg))))
          .child(v_flex().gap(6)
            .child(div().text_size(T.sm).font_semibold().text_color(O.fg).child("About"))
            .child(div().h(63).overflow_hidden().text_size(T.sm).line_height(1.5).text_color(O.mutedFg).child(a.about ?? ""))
            .child(div().text_size(T.xs).text_color(O.passive).child(a.when ?? "")))
          .child(div().flex_1())
          .child(h_flex().child(stat(runs.length, "Runs")).child(stat(drafted, "Drafted")).child(stat(lastLabel, r?.status ? `Last · ${r.status}` : "Last run"))))
        .child(avatar));
    }
  },

  // The Assistants page: each work bot as its character; a click opens its page.
  // The Assistants side list (the nav beside the icons): its title, then each assistant with its face; a
  // pick opens it on the page (pipeline.asPick, which the page's copy takes up).
  assistantsNav() {
    if (!this.asList && !this.asListT && this.renderCx) this.asListT = this.renderCx.timer.after(0, (cx) => cx.spawn(async (cx) => {
      try { this.asList = JSON.parse(await fs.readFile(`${ROOT}/assistants.json`, "utf8")).assistants ?? []; } catch { this.asList = []; }
      cx.notify();
    }));
    const list = this.asList ?? [];
    const cur = shared("pipeline.asPick")?.name ?? null;
    const when = (a) => { const s = a.schedule ?? {}; return s.after ? `Weekdays ${s.after}` : ""; };
    return v_flex().id("as-nav").size_full().min_h(0)
      .child(h_flex().flex_none().h(32).mx(10).mt(10).mb(4).pl(4).items_center().text_size(T.lg).font_semibold().text_color(O.fg).child("Assistants"))
      .child(navList("as-list")
        .when(!this.asList, (el) => el.child(navNote("Reading your assistants…")))
        .when(Boolean(this.asList) && !list.length, (el) => el.child(navNote("No assistants yet.")))
        .children(list.map((a) => {
          const on = cur === a.name;
          const pick = () => setShared("pipeline.asPick", { name: a.name, at: Date.now() });
          return navRow(`asn-${a.name}`, { on, lead: this.asFace(a, 18), go: pick })
            .on_click((_e, cx) => { pick(); setShared("pipeline.goScope", { scope: "all", page: "assistants", at: Date.now() }); cx.notify(); })
            .child(navTitle(asName(a), { on })).child(navMeta(when(a)));
        })));
  },

  assistantsView() {
    // Picked in the side list: open it here.
    const pick = shared("pipeline.asPick");
    if (pick && pick.at !== this.asPickAt) { this.asPickAt = pick.at; this.asOpen = pick.name; }
    const list = this.assistants ?? [];
    const open = list.find((a) => a.name === this.asOpen) ?? null;
    const tint = JOB_COLOR.assistant;
    const W = AS_CARD.w, H = AS_CARD.h;
    // The details slide in from the right: drawn offset and clear, then (a tick later) eased into place.
    if (open && this.asSlidFor !== open.name) {
      this.asSlidFor = open.name;
      this.asSlid = false;
      this.asSlideT = this.renderCx?.timer.after(16, (cx) => { this.asSlid = true; cx.notify(); });
    }
    // The cards in a grid (they reflow when the side panel is open).
    const grid = v_flex().id("as-grid").flex_1().min_w(0).h_full().min_h(0).gap(8).p(12).overflow_y_scrollbar()
      // Today's standup draft, until it's marked sent: open the thread, copy it, or mark it sent.
      .children(this.standupCard())
      .when(!list.length, (el) => el.child(ui.emptyState("as-none", "No assistants yet", "Add one to pipeline/assistants.json with its skill in skills/.")))
      .child(h_flex().flex_wrap().gap(8).items_start()
      .children(list.map((a) => this.assistantCard(a, { selected: open?.name === a.name })))
      // A new one: a Claude session that asks what it should do and sets it up.
      .child(v_flex().id("as-new").w(W).h(H).flex_none().rounded(R.lg).border(2).border_dashed().border_color(O.fg + "26")
        .items_center().justify_center().gap(8).cursor_pointer().hover((st) => st.border_color(tint + "99").bg(tint + "0d"))
        .on_click((_e, cx) => this.newAssistant(cx))
        .child(div().size(44).rounded_full().bg(tint + "26").flex().items_center().justify_center().text_size(24).text_color(tint).child("+"))
        .child(div().text_size(T.md).font_semibold().text_color(O.fg).child(this.asMaking ? "Starting…" : "New assistant"))
        .child(div().max_w(320).text_center().text_size(T.sm).text_color(O.mutedFg)
          .child("Claude asks what it should do and when it runs, then sets it up."))));
    const narrow = this.narrow();
    // One main container, like Projects: its bar, then the cards, and the open assistant's boxes inside it on the right.
    const bar = h_flex().flex_none().h(48).px(14).gap(8).items_center().border_b(1).border_color(O.border)
      .child(div().flex_1().text_size(T.md).font_semibold().text_color(O.fg).child("Assistants"))
      .child(ui.button("as-new-btn", this.asMaking ? "Starting…" : "＋ New assistant", { variant: "default", size: "xs", onClick: (cx) => this.newAssistant(cx) }));
    const inside = h_flex().id("as-body").flex_1().min_h(0).w_full()
      .when(!(narrow && open), (el) => el.child(grid))
      // The side panel: the open bot's result and runs, sliding in from the right; × shuts it.
      .when(Boolean(open), (el) => el.child(v_flex().id("as-side").relative().when(narrow, (e2) => e2.flex_1()).when(!narrow, (e2) => e2.w(520).flex_none()).min_w(0).h_full().p(12).pl(0)
        .left(this.asSlid ? 0 : 48).opacity(this.asSlid ? 1 : 0)
        .transition("left", { duration: 240, easing: "ease-out" }).transition("opacity", { duration: 200, easing: "ease-out" })
        .child(this.assistantPage(open))));
    return v_flex().flex_1().min_h(0).px(12).py(4)
      .child(v_flex().id("as-main").flex_1().min_h(0).w_full().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
        .child(bar).child(inside));
  },

  // Shutting the side panel: it slides back out, then goes.
  closeAs(cx) {
    this.asSlid = false;
    cx.notify();
    this.asCloseT = cx.timer.after(240, (cx) => { this.asOpen = null; this.asSlidFor = null; cx.notify(); });
  },

  // New assistant: a Claude session in herdr_setup (named like the chats page's, so it opens there)
  // that interviews Dylan and adds the assistant: pipeline/assistants.json and its skill in skills/.
  newAssistant(cx) {
    if (this.asMaking) return;
    this.asMaking = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const id = ((await exec("uuidgen", []).catch(() => null))?.stdout ?? "").trim().toLowerCase();
      const repo = `${home()}/Documents/projects/herdr_setup`;
      const prompt = "Let's make a new work assistant for the Hive board's Assistants page. Ask me, one question at a time: what it should do, "
        + "and when it should run (schedule, or only when I press Run now). The board calls it \"<title> Bot\" (Standup Bot); pick a character for its face yourself. "
        + "Then add it to pipeline/assistants.json (follow its _doc and the standup entry) and write its skill in skills/<name>/SKILL.md, "
        + "modelled on skills/standup. Show me the entry and the skill before you finish.";
      const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
      const r = id ? await exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${id.slice(0, 8)}`, "--cwd", repo, ...shell, "claude", "--session-id", id, prompt])
        .catch(() => null) : null;
      this.asMaking = false;
      let ok = false;
      try { ok = Boolean(JSON.parse(r?.stdout ?? "{}").address); } catch {}
      // Marked new (as the Chats page's own + does), so the chat waits for its first words instead of
      // saying the session doesn't exist (its transcript is only written once Claude starts).
      if (ok) {
        (this.newChats ??= new Set()).add(id);
        this.trFast = Date.now(); this.sessAt = 0;
        openSession({ id, title: "New assistant", cwd: repo });
        setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() });
      }
      else notify({ title: "Couldn't start it", body: String(r?.stderr ?? "hc run failed").trim().slice(0, 200), level: "error" });
      cx.notify();
    });
  },

  // One assistant: who it is, when it runs, Run now, and its runs (newest first) with their results.
  assistantPage(a) {
    const live = terminals().filter((x) => x.state === "live");
    const liveAddr = new Set(live.map((x) => x.address));
    const runs = this.asRuns?.[a.name] ?? [];
    const chat = (addr) => this.popChat({ addr, role: "assistant", who: asName(a), robot: a.character, ticket: a.title, project: null });
    // A bento page: its profile card on the left; on the right the picked run's result (today's draft,
    // say) with what you can do with it, and every run as a compact row (a click shows it above).
    const sel = runs.find((x) => x.started === this.asRunSel?.[a.name]) ?? runs[0];
    const statusOf = (x) => (x.addr && liveAddr.has(x.addr) && !x.result ? "running" : x.result?.status ?? (x.error ? "error" : "ended"));
    const colorOf = (st) => (st === "running" ? O.working : st === "drafted" ? O.ready : st === "error" ? O.needs : O.passive);
    // (Herdr's JS ignores toLocaleString's options, so "Wed, Dec 3, 9:05 AM" is built here.)
    const when = (x) => stamp(x.started);
    const panel = (id) => v_flex().id(id).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge).overflow_hidden();
    const head = (title, right = null) => h_flex().flex_none().h(48).px(16).gap(8).items_center().border_b(1).border_color(O.border)
      .child(div().flex_1().text_size(T.base).font_semibold().text_color(O.fg).child(title)).when(Boolean(right), (el) => el.child(right));
    const st = sel ? statusOf(sel) : null, r = sel?.result, alive = sel?.addr && liveAddr.has(sel.addr);
    const close = div().id("as-close").size(28).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
      .text_color(O.mutedFg).hover((h) => h.bg(O.hover).text_color(O.fg)).tooltip("Close")
      .on_click((_e, cx) => this.closeAs(cx)).child(svg("mods/workspace-chrome/x.svg").size(14));
    const result = panel("as-result").flex_1().min_h(0)
      .child(head(`${asName(a)} · Result`, h_flex().gap(10).items_center().when(Boolean(sel), (el) => el.child(h_flex().gap(6).items_center()
        .child(div().size(7).rounded_full().bg(colorOf(st))).child(div().text_size(T.sm).text_color(colorOf(st)).child(st))
        .child(div().text_size(T.sm).text_color(O.passive).child(`· ${when(sel)}`)))).child(close)))
      .child(!sel ? div().flex_1().flex().items_center().justify_center().p(24).text_size(T.sm).text_color(O.mutedFg).child(`No runs yet. ${a.when ?? ""}, or Run now.`)
        : v_flex().flex_1().min_h(0).p(16).gap(12)
          .child(div().flex_1().min_h(0).overflow_y_scrollbar()
            .child(r?.text ? div().max_w(760).text_size(T.base).line_height(1.6).text_color(O.fg).child(r.text)
              : div().text_size(T.sm).text_color(sel.error ? O.failed : O.mutedFg).child(sel.error ?? (st === "running" ? "Working on it…" : "This run left no result."))))
          .when(Boolean(r?.since), (el) => el.child(div().text_size(T.xs).text_color(O.passive).child(`Covers since ${stamp(r.since)}`)))
          .child(h_flex().flex_none().gap(8)
            .when(Boolean(r?.text), (el) => el.child(ui.button("asr-copy", "Copy", { variant: "default", size: "sm", onClick: () => exec("zsh", ["-c", `printf %s ${JSON.stringify(r.text)} | pbcopy`]) })))
            .when(Boolean(r?.thread), (el) => el.child(ui.button("asr-thread", "Open thread", { variant: "outline", size: "sm", onClick: () => openLink(r.thread) })))
            .when(Boolean(alive), (el) => el.child(ui.button("asr-chat", "Open chat", { variant: "outline", size: "sm", onClick: () => chat(sel.addr) })))));
    const list = panel("as-runs").flex_none().max_h(300)
      .child(head(`Runs · ${runs.length}`))
      .child(v_flex().min_h(0).p(6).gap(2).overflow_y_scrollbar()
        .when(!runs.length, (el) => el.child(div().p(12).text_size(T.sm).text_color(O.mutedFg).child("Nothing yet.")))
        .children(runs.map((x, i) => {
          const on = x === sel, xs = statusOf(x);
          return h_flex().id(`asr-${i}`).flex_none().h(40).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
            .when(on, (el) => el.bg(O.fg + "14")).when(!on, (el) => el.hover((h) => h.bg(O.hover)))
            .on_click((_e, cx) => { this.asRunSel = { ...(this.asRunSel ?? {}), [a.name]: x.started }; cx.notify(); })
            .child(div().size(8).flex_none().rounded_full().bg(colorOf(xs)))
            .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(when(x)))
            .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(x.by === "dylan" ? "by you" : x.by === "schedule" ? "scheduled" : ""))
            .child(div().w(64).flex_none().text_size(T.xs).text_color(colorOf(xs)).child(xs));
        })));
    const narrow = this.narrow();
    return v_flex().flex_1().min_h(0).h_full().gap(8).child(result).child(list);
  },

  // Today's standup draft, on the Assistants page: the text, copy, and the thread to send it in.
  standupCard() {
    const s = this.standup, today = ymd();
    if (!s || s.date !== today || s.status !== "drafted") return [];
    let done = null;
    try { done = localStorage.getItem("standupDone"); } catch {}
    if (done === today) return [];
    return [ui.card("standup").p(16).gap(10).border_l(3).border_color(JOB_COLOR.shepherd)
      .child(h_flex().gap(8).items_center()
        .child(ui.cardTitle("Your standup is drafted"))
        .child(div().text_size(T.xs).text_color(O.mutedFg).child("a Slack draft in today's #platform thread: open it and send"))
        .child(div().flex_1())
        .when(Boolean(s.thread), (el) => el.child(ui.button("su-open", "Open thread", { variant: "default", size: "xs", onClick: () => openLink(s.thread) })))
        .child(ui.button("su-copy", "Copy", { variant: "outline", size: "xs", onClick: () => exec("zsh", ["-c", `printf %s ${JSON.stringify(s.text)} | pbcopy`]) }))
        .child(ui.button("su-done", "Sent", { variant: "ghost", size: "xs", onClick: (cx) => { try { localStorage.setItem("standupDone", today); } catch {} cx.notify(); } })))
      .child(div().max_w(860).text_size(T.base).line_height(1.55).font_family(MONO).child(s.text))];
  },
};
