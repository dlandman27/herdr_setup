// Recent: the places, chats, tickets and PRs Dylan was just in, newest first, as chips in the top bar
// (the work side's title strip) so one click reopens any of them. The main board copy records where you
// are (trackRecent in main.js); a ticket is recorded when it opens. Shared, so every copy sees the list.
import { shared, setShared } from "herdr";
import { openSession } from "./sessions.js";

const MAX = 10;
// (Spots on the old Needs you / Inbox page, which is gone, are left out.)
const gone = (e) => ["needs", "inbox"].includes(e?.open?.place?.page) || e?.open?.place?.scope === "needs";
export const recentList = () => (shared("pipeline.recent") ?? []).filter((e) => !gone(e));
// The one you're on (lit in the bar).
export const recentCurrent = () => shared("pipeline.recentCur") ?? null;

// Note that you're at `e` ({ key, kind, title, icon, open }). The chips keep their order: a spot already
// there just lights up (its title refreshed); a new one goes on the end, and past MAX the one visited
// longest ago (never the current one) drops off. Dragging is the only thing that reorders them.
export function remember(e) {
  if (!e?.key || !e.title) return;
  const skip = shared("pipeline.recentSkip");
  if (skip?.key === e.key && Date.now() < skip.until) return;
  const list = recentList(), i = list.findIndex((x) => x.key === e.key);
  if (recentCurrent() !== e.key) setShared("pipeline.recentCur", e.key);
  if (i >= 0) {
    if (list[i].title !== e.title) setShared("pipeline.recent", list.map((x, j) => (j === i ? { ...x, title: e.title, open: e.open, at: Date.now() } : x)));
    return;
  }
  let next = [...list, { ...e, at: Date.now() }];
  while (next.length > MAX) {
    const old = next.filter((x) => x.key !== e.key).reduce((a, b) => ((a.at ?? 0) <= (b.at ?? 0) ? a : b));
    next = next.filter((x) => x !== old);
  }
  setShared("pipeline.recent", next);
}

// Drag: put `key` before (or after) `over`.
export function moveRecent(key, over, after) {
  const list = recentList(), item = list.find((x) => x.key === key);
  if (!item || key === over) return;
  const rest = list.filter((x) => x.key !== key), at = rest.findIndex((x) => x.key === over);
  if (at < 0) return;
  rest.splice(at + (after ? 1 : 0), 0, item);
  setShared("pipeline.recent", rest);
}

export function forget(key) {
  setShared("pipeline.recent", recentList().filter((x) => x.key !== key));
}

// Open it again, the way the ⌘K menu does (ask the main board).
export function reopen(e) {
  const o = e.open ?? {};
  const go = (scope, page) => setShared("pipeline.goScope", { scope, page, at: Date.now() });
  if (o.place) {
    if (o.place.scope === "agents") setShared("pipeline.sessSel", null);
    go(o.place.scope, o.place.page);
  } else if (o.ticket) setShared("pipeline.openTicket", { id: o.ticket });
  else if (o.pr) { setShared("pipeline.prSel", o.pr); go("prs", "review"); }
  else if (o.session) { openSession(o.session); go("agents", "running"); }
  else if (o.agent) setShared("pipeline.sideOp", { op: "center", view: { agent: o.agent }, at: Date.now() });
}

// Favorites: spots Dylan starred (the ☆ on the top bar's current chip), listed under Favorites at the
// bottom of the nav. Same entries as Recent; shared (so saved with the board's shared state).
export const favorites = () => shared("pipeline.favorites") ?? [];
export const isFavorite = (key) => favorites().some((x) => x.key === key);
export function toggleFavorite(e) {
  if (!e?.key) return;
  const list = favorites();
  setShared("pipeline.favorites", isFavorite(e.key) ? list.filter((x) => x.key !== e.key) : [...list, { key: e.key, kind: e.kind, title: e.title, icon: e.icon, open: e.open }]);
}

// Back and forward (the top bar's ‹ ›): every spot you land on, in order, and where you are in it.
// The main board records it (navRecord, from where you are now); ‹ › jump along it without rewriting it.
const HIST_MAX = 50;
export const navHist = () => shared("pipeline.navHist") ?? { list: [], i: -1, jump: null };
export function navRecord(e) {
  if (!e?.key) return;
  const h = navHist();
  if (h.list[h.i]?.key === e.key) return;
  // Arrived where ‹ or › was going: that's the spot now, nothing new to add.
  if (h.jump && h.jump === e.key) { setShared("pipeline.navHist", { ...h, jump: null }); return; }
  const list = [...h.list.slice(0, h.i + 1), { key: e.key, kind: e.kind, title: e.title, icon: e.icon, open: e.open }].slice(-HIST_MAX);
  setShared("pipeline.navHist", { list, i: list.length - 1, jump: null });
}
export function navGo(step) {
  const h = navHist(), i = h.i + step, e = h.list[i];
  if (!e) return;
  setShared("pipeline.navHist", { ...h, i, jump: e.key });
  reopen(e);
}

// Closing the tab you're on (ctrl-W): it leaves the bar and you land on the tab to its left (the one to
// its right when it was first). It's skipped for a moment, so the recorder doesn't put it straight back
// while the board is still on it.
export function closeCurrent() {
  const list = recentList(), cur = recentCurrent(), i = list.findIndex((x) => x.key === cur);
  if (i < 0) return;
  const next = list[i - 1] ?? list[i + 1] ?? null;
  setShared("pipeline.recentSkip", { key: cur, until: Date.now() + 2500 });
  forget(cur);
  if (next) reopen(next);
}
