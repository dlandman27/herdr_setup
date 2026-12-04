// Web links open in the app: a browser tab in the right panel (the main board copy does it, so any
// copy, or another mod, can ask through "pipeline.sideOp"). Anything else (a file, an app link) goes
// to macOS. A Herdr without web blocks falls back to the browser (righttabs.js addTab).
import { exec, setShared } from "herdr";

export function openLink(url) {
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) return exec("open", [url]);
  setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "web", url, n: Date.now() }, at: Date.now() });
}
