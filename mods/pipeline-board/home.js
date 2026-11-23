// The desk feed (pipeline/bin/desk): the board reads it for the Reviews page (PRs to review). The Inbox
// page that showed the rest (Slack, Linear, bot questions) is gone. Also the paths of the helper CLIs.
import { exec, home, setShared } from "herdr";

export const DESK = `${home()}/.claude/pipeline/bin/desk`;
// hc send that makes sure the message is submitted (a long session can drop the Enter after the paste).
export const HSEND = `${home()}/.claude/pipeline/bin/hsend`;

// Reads the visible items (desk list); `sync` asks every source first.
export async function loadDesk(view, sync = false) {
  if (sync) await exec(DESK, ["sync"]).catch(() => null);
  const r = await exec(DESK, ["list"]).catch(() => null);
  if (r?.code === 0) { try { view.desk = JSON.parse(r.stdout); setShared("pipeline.deskPrs", view.desk.items.filter((i) => i.source === "prs")); } catch {} }
}
