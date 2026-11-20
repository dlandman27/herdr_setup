import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreWord, scoreItem, rank, flat, remember } from "../mods/pipeline-board/palette-match.js";

const ITEMS = [
  { key: "place:inbox", kind: "place", title: "Inbox" },
  { key: "place:tickets", kind: "place", title: "Tickets" },
  { key: "place:prs", kind: "place", title: "PRs" },
  { key: "place:nuo", kind: "place", title: "New User Offer", sub: "Project" },
  { key: "place:nuo:docs", kind: "place", title: "New User Offer · Docs", deep: true },
  { key: "ticket:PLAT-1099", kind: "ticket", id: "PLAT-1099", title: "Banner on the home screen", sub: "Build · New User Offer" },
  { key: "ticket:PLAT-1120", kind: "ticket", id: "PLAT-1120", title: "Offer cards API", sub: "Todo" },
  { key: "pr:cb-hooks#512", kind: "pr", title: "feat(plat-1194): Fin payments connector route", sub: "cb-hooks #512 · scolo1988" },
  { key: "session:abc", kind: "session", title: "herdr palette", sub: "herdr_setup" },
  { key: "bot:PLAT-1099-builder", kind: "bot", title: "Builder · PLAT-1099", sub: "working" },
];

test("a ticket number on its own finds its ticket first", () => {
  assert.equal(scoreWord("1099", "Banner", "PLAT-1099"), 1000);
  const g = rank(ITEMS, "1099");
  assert.equal(flat(g)[0].key, "ticket:PLAT-1099");
});

test("prefix beats word start beats anywhere beats letters in order", () => {
  const p = scoreWord("ban", "Banner on the home"), w = scoreWord("home", "Banner on the home"),
    a = scoreWord("ann", "Banner on the home"), s = scoreWord("bth", "Banner on the home");
  assert.ok(p > w && w > a && a > s && s > 0, `${p} ${w} ${a} ${s}`);
  assert.equal(scoreWord("xyz", "Banner"), 0);
});

test("every word has to match", () => {
  assert.ok(scoreItem("offer cards", ITEMS[6]) > 0);
  assert.equal(scoreItem("offer zebra", ITEMS[6]), 0);
});

test("nothing typed: places (not sub-pages), then a few of each kind; recent first", () => {
  const g = rank(ITEMS, "", { recent: ["ticket:PLAT-1120", "gone"] });
  assert.deepEqual(g.map((x) => x.key), ["recent", "place", "ticket", "pr", "session", "bot"]);
  assert.deepEqual(g[0].items.map((x) => x.key), ["ticket:PLAT-1120"]);
  assert.ok(!g[1].items.some((x) => x.deep));
  assert.ok(!g[2].items.some((x) => x.key === "ticket:PLAT-1120")); // not twice
});

test("typed: sub-pages show, groups ordered by their best match", () => {
  const g = rank(ITEMS, "docs");
  assert.equal(flat(g)[0].key, "place:nuo:docs");
  const h = rank(ITEMS, "fin pay");
  assert.equal(h[0].key, "pr");
});

test("a filter keeps one kind", () => {
  assert.deepEqual(flat(rank(ITEMS, "", { filter: "ticket" })).map((x) => x.kind), ["ticket", "ticket"]);
  assert.deepEqual(flat(rank(ITEMS, "offer", { filter: "place" })).every((x) => x.kind === "place"), true);
});

test("remember: newest first, no repeats", () => {
  assert.deepEqual(remember(["a", "b", "c"], "b"), ["b", "a", "c"]);
});
