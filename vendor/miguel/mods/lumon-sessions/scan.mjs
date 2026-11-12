// Lists Claude Code sessions as JSON for the lumon-sessions pane: newest first,
// each with its title, last prompt, folder and whether a claude process has it open.
// Reads only each file's tail (some are 25 MB) and caches by size + mtime.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = os.homedir();
const PROJECTS = path.join(HOME, ".claude/projects");
const LIVE = path.join(HOME, ".claude/sessions");
const CACHE = path.join(HOME, ".cache/lumon-sessions/index.json");
const TAIL = 512 * 1024;
const HEAD = 256 * 1024;

const readSlice = (file, start, len) => {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, start);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
};

const records = (text) =>
  text.split("\n").flatMap((l) => {
    if (!l.startsWith("{")) return [];
    try { return [JSON.parse(l)]; } catch { return []; }
  });

const promptText = (r) => {
  const c = r.message?.content;
  const s = typeof c === "string" ? c : Array.isArray(c) ? c.find((p) => p.type === "text")?.text : null;
  if (!s || s.startsWith("<") || s.startsWith("Caveat:")) return null;
  return s;
};

function describe(file, size) {
  const tail = records(readSlice(file, Math.max(0, size - TAIL), Math.min(size, TAIL)));
  const head = size > TAIL ? records(readSlice(file, 0, Math.min(size, HEAD))) : tail;
  let title = null, ai = null, last = null, cwd = null, entry = null;
  for (const r of tail) {
    if (r.type === "custom-title" && r.customTitle) title = r.customTitle;
    if (r.type === "ai-title" && r.aiTitle) ai = r.aiTitle;
    if (r.type === "last-prompt" && r.lastPrompt) last = r.lastPrompt;
    entry ??= r.entrypoint;
  }
  // Where it started: claude --resume only finds a session from its own project folder.
  let first = null, users = 0;
  for (const r of head) {
    cwd ??= r.cwd;
    entry = r.entrypoint ?? entry;
    if (entry) break;
  }
  for (const r of head) {
    cwd ??= r.cwd;
    if (r.type === "custom-title" && r.customTitle && !title) title = r.customTitle;
    if (r.type === "user" && !r.isMeta && !r.isSidechain) {
      const p = promptText(r);
      if (p) { users++; first ??= p; }
    }
  }
  const one = (s) => s?.replace(/\s+/g, " ").trim().slice(0, 300) ?? null;
  return { title: one(title ?? ai ?? first), prompt: one(last ?? first), cwd, headless: entry === "sdk-cli" || /^REPO: \S+\s+PR NUMBER:/.test(first ?? ""), empty: !users && !last };
}

function liveIds() {
  const ids = new Set();
  let names = [];
  try { names = fs.readdirSync(LIVE).filter((n) => n.endsWith(".json")); } catch {}
  for (const n of names) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(LIVE, n), "utf8"));
      process.kill(s.pid, 0);
      if (s.sessionId) ids.add(s.sessionId);
    } catch {}
  }
  return ids;
}

let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch {}
const next = {};
const out = [];
const live = liveIds();

for (const dir of fs.readdirSync(PROJECTS)) {
  // Agents' scratchpad and worktree folders are gone by the time anyone resumes.
  if (dir.startsWith("-private-tmp-") || dir.startsWith("-tmp-")) continue;
  let names;
  try { names = fs.readdirSync(path.join(PROJECTS, dir)); } catch { continue; }
  for (const n of names) {
    if (!n.endsWith(".jsonl")) continue;
    const file = path.join(PROJECTS, dir, n);
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const key = `v4:${st.size}:${st.mtimeMs}`;
    let info = cache[file]?.key === key ? cache[file].info : null;
    if (!info) {
      try { info = describe(file, st.size); } catch { continue; }
    }
    next[file] = { key, info };
    if (info.empty || info.headless || !info.cwd || !fs.existsSync(info.cwd)) continue;
    const id = n.slice(0, -6);
    out.push({ id, ...info, at: st.mtimeMs, live: live.has(id) });
  }
}

fs.mkdirSync(path.dirname(CACHE), { recursive: true });
fs.writeFileSync(CACHE, JSON.stringify(next));
out.sort((a, b) => b.at - a.at);
process.stdout.write(JSON.stringify(out));
