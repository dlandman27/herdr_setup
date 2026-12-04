// Markdown through the kit's native TextView.markdown (headings, lists, tasks, quotes, code, tables,
// links), after dropping what GitHub hides: HTML comments and layout tags (PR templates are full of
// them). Used for PR descriptions, reviews and comments, Linear docs and inbox previews.
import { TextView } from "gpui-base";
import { O, T } from "./look.js";
import { openLink } from "./links.js";

export function clean(md) {
  return String(md ?? "").replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(details|summary|br|p|div|sub|sup|img|picture|source)[^>]*>/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}

export function markdown(md, id = "md", { size = T.base, color = O.fg } = {}) {
  // Links open in the app (a browser tab in the right panel).
  return TextView.markdown(id, clean(md)).selectable(true).on_link_click((url) => openLink(url)).text_size(size).text_color(color);
}
