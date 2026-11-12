// Pure helpers for the ticket window's Linear parts (threads, history, relations, resources).
// No herdr imports, so node can test them (tests/issue-view.test.mjs).
const byTime = (a, b) => a.at.localeCompare(b.at);

function comment(c) {
  const via = c.botActor?.name === "Slack" || c.externalUser ? "Slack" : null;
  return { id: c.id, at: c.createdAt, who: c.user?.name ?? c.botActor?.name ?? c.externalUser?.name ?? "Someone", body: c.body ?? "", via };
}

// Comments as Linear shows them: each thread's root, its replies beneath, oldest first.
export function threads(comments) {
  const all = (comments ?? []).map((c) => ({ ...comment(c), parent: c.parent?.id ?? null }));
  const ids = new Set(all.map((c) => c.id));
  const roots = all.filter((c) => !c.parent || !ids.has(c.parent)).map(({ parent, ...c }) => ({ ...c, replies: [] }));
  const byId = new Map(roots.map((r) => [r.id, r]));
  for (const { parent, ...reply } of all) if (parent && byId.has(parent)) byId.get(parent).replies.push(reply);
  for (const r of roots) r.replies.sort(byTime);
  return roots.sort(byTime);
}

const names = (xs) => {
  const n = (xs ?? []).map((x) => x.name);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0];
};

// One line for a Linear history entry, or null when it's nothing we show.
export function historyLine(h) {
  const who = h.actor?.name ?? h.botActor?.name ?? "Someone";
  if (h.toState && h.fromState) return `${who} changed status from ${h.fromState.name} to ${h.toState.name}`;
  if (h.toCycle) return `${who} moved it to Cycle ${h.toCycle.number}`;
  if (h.addedLabels?.length) return `${who} added ${names(h.addedLabels)}`;
  if (h.removedLabels?.length) return `${who} removed ${names(h.removedLabels)}`;
  return null;
}

const OUT = { blocks: "Blocks", related: "Related", duplicate: "Duplicate of" };
const IN = { blocks: "Blocked by", related: "Related", duplicate: "Duplicated by" };
const ORDER = ["Blocked by", "Blocks", "Related", "Duplicate of", "Duplicated by"];

export function relationRows(issue) {
  const row = (kind, x) => ({ kind, id: x.identifier, title: x.title, state: x.state?.name ?? "" });
  return [
    ...(issue?.relations?.nodes ?? []).filter((r) => OUT[r.type]).map((r) => row(OUT[r.type], r.relatedIssue)),
    ...(issue?.inverseRelations?.nodes ?? []).filter((r) => IN[r.type]).map((r) => row(IN[r.type], r.issue)),
  ].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

// Linked resources (Intercom, Slack, …). GitHub PRs are left out: they show under Links.
export function resourceRows(attachments) {
  return (attachments?.nodes ?? [])
    .filter((a) => !/github\.com\/.+\/pull\/\d+/.test(a.url ?? ""))
    .map((a) => ({ title: a.title, url: a.url, source: a.sourceType ?? "link" }));
}
