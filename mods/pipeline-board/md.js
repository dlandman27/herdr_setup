// Markdown, drawn: headings, paragraphs, bullet / numbered / task lists, quotes, code blocks, tables
// and rules. Inline: **bold**, *italic*, `code` and [links](url) (a link is its text, clickable). HTML
// comments and tags are dropped (PR templates are full of them). Enough for PR descriptions, reviews,
// comments and Linear docs; not a full CommonMark parser.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec } from "herdr";
import { O, T, R, MONO } from "./look.js";

const CODE_BG = "#ffffff0f";

// Inline runs: [{ text, bold, italic, code, url }].
function runs(text) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)[^)]*\)|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|<(https?:[^>\s]+)>|(https?:\/\/[^\s)]+))/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[2] ?? m[3]) out.push({ text: m[2] ?? m[3], bold: true });
    else if (m[4]) out.push({ text: m[4], code: true });
    else if (m[5]) out.push({ text: m[5], url: m[6] });
    else if (m[7] ?? m[8]) out.push({ text: m[7] ?? m[8], italic: true });
    else out.push({ text: m[9] ?? m[10], url: m[9] ?? m[10] });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

function inline(text, id, size = T.base, color = O.fg) {
  // A long paragraph is one text block (formatting marks dropped): a block per word costs too much to draw.
  if (text.split(/\s+/).length > 70) return div().text_size(size).line_height(1.55).text_color(color)
    .child(runs(text).map((p) => p.text).join(""));
  const parts = runs(text);
  if (parts.length === 1 && !parts[0].bold && !parts[0].code && !parts[0].url && !parts[0].italic)
    return div().text_size(size).line_height(1.55).text_color(color).child(parts[0].text);
  return h_flex().flex_wrap().items_baseline().text_size(size).line_height(1.55).text_color(color)
    .children(parts.flatMap((p, i) => {
      if (p.code) return [div().id(`${id}-c${i}`).px(4).rounded(R.xs).bg(CODE_BG).font_family(MONO).text_size(size - 1).child(p.text)];
      if (p.url) return [div().id(`${id}-l${i}`).text_color("#93c5fd").cursor_pointer().hover((st) => st.text_color("#bfdbfe"))
        .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [p.url]); }).child(p.text)];
      // Plain words wrap one by one (a flex row only wraps between children).
      return p.text.split(/(\s+)/).filter(Boolean).map((w, j) => div().id(`${id}-w${i}-${j}`)
        .when(Boolean(p.bold), (el) => el.font_semibold()).when(Boolean(p.italic), (el) => el.italic()).child(w.replace(/ /g, " ")));
    }));
}

export function markdown(md, id = "md", { size = T.base, color = O.fg } = {}) {
  const src = String(md ?? "").replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?(details|summary|br|p|div|sub|sup|img)[^>]*>/gi, "");
  const lines = src.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const key = `${id}-${i}`;
    if (/^\s*```/.test(l)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      blocks.push(v_flex().id(key).p(10).rounded(R.md).bg(CODE_BG).font_family(MONO).text_size(size - 1).text_color(color)
        .children(code.map((c, j) => div().id(`${key}-${j}`).child(c.replace(/ /g, " ") || " "))));
      continue;
    }
    if (!l.trim()) continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { blocks.push(div().id(key).pt(blocks.length ? 8 : 0).child(inline(h[2], key, h[1].length <= 1 ? T.xl : h[1].length === 2 ? T.lg : T.md, "#ffffff").font_semibold())); continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { blocks.push(div().id(key).h(1).my(4).bg(O.border)); continue; }
    if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, ""));
      i--;
      blocks.push(div().id(key).pl(12).border_l(3).border_color(O.border).child(inline(q.join(" "), key, size, O.mutedFg)));
      continue;
    }
    if (/^\s*\|/.test(l)) {
      const rows = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      i--;
      blocks.push(v_flex().id(key).rounded(R.md).border(1).border_color(O.border).children(rows.map((r, ri) => h_flex().id(`${key}-r${ri}`)
        .when(ri > 0, (el) => el.border_t(1).border_color(O.border)).when(ri === 0, (el) => el.bg(CODE_BG))
        .children(r.map((c, ci) => div().id(`${key}-r${ri}c${ci}`).flex_1().min_w(0).px(8).py(5).child(inline(c, `${key}-r${ri}c${ci}`, size - 1, color)))))));
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/.exec(l);
    if (li) {
      const depth = Math.min(3, Math.floor(li[1].replace(/\t/g, "  ").length / 2));
      const mark = li[3] ? (/x/i.test(li[3]) ? "☑" : "☐") : /\d/.test(li[2]) ? li[2] : "•";
      blocks.push(h_flex().id(key).gap(8).items_start().pl(4 + depth * 16)
        .child(div().flex_none().min_w(14).text_size(size).text_color(O.mutedFg).child(mark))
        .child(div().flex_1().min_w(0).child(inline(li[4], key, size, color))));
      continue;
    }
    // A paragraph: lines until a blank line or another block.
    const para = [l.trim()];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^\s*(#{1,6}\s|```|>|\||[-*+]\s|\d+[.)]\s)/.test(lines[i + 1])) para.push(lines[++i].trim());
    blocks.push(div().id(key).child(inline(para.join(" "), key, size, color)));
  }
  return v_flex().gap(6).children(blocks);
}
