// The ⌘K menu's list, without any drawing: what it can jump to (places, tickets, PRs, sessions,
// bots), how a query ranks them and how they're grouped. Node-tested (tests/palette.test.mjs).

// Each kind's group, in the order groups show with nothing typed.
export const GROUPS = [
  ["recent", "Recent"],
  ["place", "Places"],
  ["ticket", "Tickets"],
  ["pr", "PRs"],
  ["session", "Sessions"],
  ["bot", "Bots"],
];
// The filter chips (Tab cycles them): "all", or one kind.
export const FILTERS = [["all", "All"], ["place", "Places"], ["ticket", "Tickets"], ["pr", "PRs"], ["session", "Sessions"], ["bot", "Bots"]];

const lower = (s) => String(s ?? "").toLowerCase();

// How well `q` (one word, lowercase) matches `text`: 0 is no match. A ticket number on its own
// ("1099") matches its ID; then whole-text prefix, a word's start, anywhere, and last letters in order.
export function scoreWord(q, text, id = "") {
  if (!q) return 1;
  const t = lower(text), i = lower(id);
  if (i && (i === q || i.split("-").pop() === q)) return 1000;
  if (i && i.startsWith(q)) return 700;
  if (t.startsWith(q)) return 500;
  const at = t.indexOf(q);
  if (at > 0 && /[\s\-_/.#·:(]/.test(t[at - 1])) return 320;
  if (at >= 0) return 200;
  // Letters in order ("nuo" → New User Offer): closer together scores higher.
  let pos = -1, first = -1, gaps = 0;
  for (const ch of q) {
    const next = t.indexOf(ch, pos + 1);
    if (next < 0) return 0;
    if (first < 0) first = next;
    else gaps += next - pos - 1;
    pos = next;
  }
  return Math.max(1, 80 - gaps * 3 - first);
}

// Every word must match somewhere in the item (its title, then its subtitle and keywords score less).
export function scoreItem(query, item) {
  const words = lower(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  let total = 0;
  for (const w of words) {
    const best = Math.max(scoreWord(w, item.title, item.id), Math.floor(scoreWord(w, `${item.sub ?? ""} ${item.keywords ?? ""}`) * 0.6));
    if (!best) return 0;
    total += best;
  }
  return total + (item.kind === "place" ? 15 : 0) + (item.boost ?? 0);
}

// The rows to show: groups of { key, label, items }. With nothing typed: recent picks, the places,
// then a few of each kind (what needs you first, as the items come). Typed: each group's best,
// groups ordered by their best match. A filter shows only its kind, and more of it.
export function rank(items, query, { filter = "all", recent = [], per = 6, perTyped = 8, perFilter = 60 } = {}) {
  const typed = query.trim().length > 0;
  const pool = filter === "all" ? items : items.filter((x) => x.kind === filter);
  const groups = [];
  if (!typed) {
    if (filter === "all") {
      const byKey = new Map(items.map((x) => [x.key, x]));
      const rec = recent.map((k) => byKey.get(k)).filter(Boolean).slice(0, 5);
      if (rec.length) groups.push({ key: "recent", label: "Recent", items: rec });
      const shown = new Set(rec.map((x) => x.key));
      for (const [k, label] of GROUPS.slice(1)) {
        const list = pool.filter((x) => x.kind === k && !shown.has(x.key));
        const n = k === "place" ? list.filter((x) => !x.deep).length : per;
        if (list.length) groups.push({ key: k, label, items: (k === "place" ? list.filter((x) => !x.deep) : list).slice(0, n) });
      }
    } else {
      const label = GROUPS.find(([k]) => k === filter)?.[1] ?? filter;
      if (pool.length) groups.push({ key: filter, label, items: pool.slice(0, perFilter) });
    }
    return groups;
  }
  const scored = pool.map((x) => ({ x, s: scoreItem(query, x) })).filter((r) => r.s > 0);
  for (const [k, label] of GROUPS.slice(1)) {
    const list = scored.filter((r) => r.x.kind === k).sort((a, b) => b.s - a.s);
    if (list.length) groups.push({ key: k, label, best: list[0].s, items: list.slice(0, filter === "all" ? perTyped : perFilter).map((r) => r.x) });
  }
  groups.sort((a, b) => b.best - a.best);
  return groups;
}

// The groups' items in order: what ↑↓ walks through.
export const flat = (groups) => groups.flatMap((g) => g.items);

// Recent picks, newest first, without repeats (kept to 8).
export const remember = (recent, key) => [key, ...recent.filter((k) => k !== key)].slice(0, 8);
