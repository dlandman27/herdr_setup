// Linear's dark diff look, sampled from its app: SF Mono on slate, green and red rows with an
// edge bar, its syntax colors, and the changed words highlighted inside paired lines. The font
// ships in ./fonts (Herdr loads a mod's fonts at start).

export const FONT = "SF Mono";
export const C = {
  bg: "#22222c", border: "#30303b", text: "#e4e5ed", dim: "#9e9ea7", lineNo: "#57585f",
  addBg: "#233d31", delBg: "#362630", addWord: "#2d5c3f", delWord: "#582e36",
  addBar: "#46c95a", delBar: "#ff6a6a", addNo: "#40ad53", delNo: "#ff6566",
  addCount: "#40ee65", delCount: "#ffa197", newFile: "#3bbb53", hover: "#2a2a35",
  keyword: "#fa9ce3", module: "#cc9dff", string: "#ffe09e", call: "#7fdedf", variable: "#fac08a",
  number: "#7fdedf", literal: "#8fa8ff", type: "#72d1fa", comment: "#999aa1",
};

const KEYWORDS = new Set(("abstract as async await break case catch class const continue debugger declare default " +
  "delete do else enum export extends finally for from func function go if implements import in instanceof " +
  "interface keyof let namespace new of package private protected public readonly return static struct super " +
  "switch throw try type typeof var while yield defer chan range select def elif lambda pass raise").split(" "));
const MODULE = new Set(["import", "from", "require"]);
const LITERALS = new Set(["true", "false", "null", "undefined", "nil", "None", "True", "False", "NaN", "Infinity"]);
const TYPES = new Set(["string", "number", "boolean", "void", "any", "unknown", "never", "object", "bigint", "symbol",
  "int", "int64", "float64", "bool", "error", "byte", "rune", "str", "dict", "list"]);
const PLAIN = new Set(["this", "self", "super"]);
const HASH_COMMENTS = new Set(["py", "yaml", "yml", "sh", "toml", "rb", "tf"]);
// Linear leaves prose and config as plain text.
const CODE = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "go", "py", "rs", "java", "kt", "rb", "sh", "yaml", "yml", "json", "tf", "sql", "swift", "c", "h", "cpp", "cs", "php"]);

// One line → [{ text, color }]. A per-line pass: a string or comment spanning lines isn't tracked.
export function tokenize(text, ext) {
  if (!CODE.has(ext)) return [{ text, color: C.text }];
  const re = HASH_COMMENTS.has(ext)
    ? /(#.*)|('(?:\\.|[^'\\])*'?|"(?:\\.|[^"\\])*"?)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)|(\s+)|([^\sA-Za-z_$\d'"#]+)/g
    : /(\/\/.*|\/\*.*?(?:\*\/|$))|('(?:\\.|[^'\\])*'?|"(?:\\.|[^"\\])*"?|`(?:\\.|[^`\\])*`?)|(\b\d[\w.]*)|([A-Za-z_$][\w$]*)|(\s+)|([^\sA-Za-z_$\d'"`]+)/g;
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const [all, comment, str, num, ident] = m;
    let color = C.text;
    if (comment) color = C.comment;
    else if (str) color = C.string;
    else if (num) color = C.number;
    else if (ident) {
      const rest = text.slice(re.lastIndex);
      if (MODULE.has(ident)) color = C.module;
      else if (KEYWORDS.has(ident)) color = C.keyword;
      else if (LITERALS.has(ident)) color = C.literal;
      else if (TYPES.has(ident) || /^[A-Z]/.test(ident)) color = C.type;
      else if (/^\s*(<[^()]*>)?\s*\(/.test(rest)) color = C.call; // foo( and foo<T>(
      else if (ident === "new") color = C.text;
      else color = C.variable; // variables, properties, this
    }
    out.push({ text: all, color });
  }
  return out;
}

// Pairs each run of removed lines with the added run after it, line by line, and marks the part
// of each pair that differs (after the common start and end) as l.change = [from, to].
export function markChanges(lines) {
  for (let i = 0; i < lines.length;) {
    if (lines[i].kind !== "-") { i++; continue; }
    let j = i;
    while (j < lines.length && lines[j].kind === "-") j++;
    let k = j;
    while (k < lines.length && lines[k].kind === "+") k++;
    for (let n = 0; n < Math.min(j - i, k - j); n++) {
      const a = lines[i + n].text, b = lines[j + n].text;
      let p = 0;
      while (p < a.length && p < b.length && a[p] === b[p]) p++;
      let s = 0;
      while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
      // Only worth showing when part of the line stayed the same.
      if (p + s > 0) {
        if (p < a.length - s) lines[i + n].change = [p, a.length - s];
        if (p < b.length - s) lines[j + n].change = [p, b.length - s];
      }
    }
    i = k;
  }
}

// Tokens cut at the changed range: [{ text, color, changed }], with whitespace made unbreakable
// (tabs as four spaces) so indentation survives layout.
export function pieces(tokens, change) {
  const out = [];
  let pos = 0;
  for (const tok of tokens) {
    const end = pos + tok.text.length;
    const cuts = [pos, ...(change ?? []).filter((c) => c > pos && c < end), end];
    for (let i = 0; i < cuts.length - 1; i++) {
      const text = tok.text.slice(cuts[i] - pos, cuts[i + 1] - pos);
      const changed = Boolean(change) && cuts[i] >= change[0] && cuts[i + 1] <= change[1];
      out.push({ text: text.replace(/\t/g, "    ").replace(/ /g, "\u00a0"), color: tok.color, changed });
    }
    pos = end;
  }
  return out;
}
