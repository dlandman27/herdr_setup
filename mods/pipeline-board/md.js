// Markdown through the kit's native TextView.markdown (headings, lists, tasks, quotes, code, tables,
// links), after dropping what GitHub hides: HTML comments and layout tags (PR templates are full of
// them). Used for PR descriptions, reviews and comments, Linear docs and inbox previews.
import { TextView } from "gpui-base";
import { O, T } from "./look.js";

export function clean(md) {
  return String(md ?? "").replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(details|summary|br|p|div|sub|sup|img|picture|source)[^>]*>/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}

export function markdown(md, id = "md", { size = T.base, color = O.fg } = {}) {
  return TextView.markdown(id, clean(md)).selectable(true).text_size(size).text_color(color);
}
