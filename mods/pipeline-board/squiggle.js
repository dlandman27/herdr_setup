// The app's squiggles: wavy outlines (selections, your chat bubbles) and wavy lines, drawn as paths.
import { div, PathBuilder } from "gpui-kit";

// A wavy rounded rectangle's outline, w×h px: the inset rounded rectangle's edge walked in small steps,
// each point pushed out along its normal by a sine (a whole number of waves round, so it closes
// cleanly). `phase` shifts the waves along the edge. Built paths are kept per size and phase.
const WAVY = new Map();
// Kept paths are capped (oldest go first): every bubble size seen while resizing would otherwise stay.
function remember(key, path) {
  WAVY.set(key, path);
  if (WAVY.size > 400) WAVY.delete(WAVY.keys().next().value);
}
function wavyPath(w, h, { r = 14, inset = 4, amp = 1.8, period = 12, phase = 0, width = 1.5 } = {}) {
  w = Math.round(w); h = Math.round(h);
  const key = `${w}x${h}|${r}|${inset}|${amp}|${period}|${phase}|${width}`;
  if (WAVY.has(key)) return WAVY.get(key);
  const x0 = inset, y0 = inset, x1 = w - inset, y1 = h - inset;
  const rr = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
  const sw = x1 - x0 - 2 * rr, sh = y1 - y0 - 2 * rr, arc = (Math.PI / 2) * rr;
  const total = 2 * sw + 2 * sh + 4 * arc;
  const waves = Math.max(1, Math.round(total / period));
  // Walk the edge once, segment by segment (straight sides, then quarter arcs), with no per-point
  // allocation beyond the point itself: a render has 50ms in all, and a tall bubble has thousands
  // of points. Each corner arc runs from angle a0 a quarter turn round its centre (cx, cy).
  const corners = [[x1 - rr, y0 + rr, -Math.PI / 2], [x1 - rr, y1 - rr, 0], [x0 + rr, y1 - rr, Math.PI / 2], [x0 + rr, y0 + rr, Math.PI]];
  const sides = [[x0 + rr, y0, 1, 0, 0, -1, sw], [x1, y0 + rr, 0, 1, 1, 0, sh], [x1 - rr, y1, -1, 0, 0, 1, sw], [x0, y1 - rr, 0, -1, -1, 0, sh]];
  const steps = Math.min(2400, Math.max(24, Math.ceil(total / 1.5)));
  const ds = total / steps, k = (2 * Math.PI * waves) / steps;
  const pts = new Array(steps);
  let i = 0, base = 0;
  const emit = (x, y, nx, ny) => { const o = amp * Math.sin(k * i + phase); pts[i] = [x + nx * o, y + ny * o]; i++; };
  for (let q = 0; q < 4 && i < steps; q++) {
    const [sx, sy, dx, dy, nx, ny, len] = sides[q];
    for (; i < steps && i * ds - base < len; ) { const t = i * ds - base; emit(sx + dx * t, sy + dy * t, nx, ny); }
    base += len;
    const [cx, cy, a0] = corners[q];
    for (; i < steps && (i * ds - base < arc || q === 3); ) {
      const a = a0 + (rr > 0 ? Math.min(i * ds - base, arc) / rr : 0), c = Math.cos(a), sn = Math.sin(a);
      emit(cx + rr * c, cy + rr * sn, c, sn);
    }
    base += arc;
  }
  const path = PathBuilder.stroke(width).add_polygon(pts, true).build();
  remember(key, path);
  return path;
}
// A wavy line `len` px long (down the page when vertical, else across), centred in its 12px-wide
// strip; built paths are kept per length and phase. `wavyLine` draws it, rocking (like wavyOutline)
// when `sway` is a period in ms.
function wavyLinePath(len, { vertical = true, amp = 3.5, period = 24, phase = 0, width = 2 } = {}) {
  len = Math.round(len);
  const key = `line|${len}|${vertical}|${amp}|${period}|${phase}|${width}`;
  if (WAVY.has(key)) return WAVY.get(key);
  const pts = [];
  for (let d = 0; d <= len; d += 1.5) {
    const o = 6 + amp * Math.sin((2 * Math.PI * d) / period + phase);
    pts.push(vertical ? [o, d] : [d, o]);
  }
  const path = PathBuilder.stroke(width).add_polygon(pts, false).build();
  remember(key, path);
  return path;
}
export function wavyLine(len, color, opts = {}) {
  if (!(len > 8)) return null;
  const { sway = 0, vertical = true, ...shape } = opts;
  const box = (el) => (vertical ? el.w(12).h(Math.round(len)) : el.w(Math.round(len)).h(12));
  const layer = (phase) => box(window.paint_path(wavyLinePath(len, { ...shape, vertical, phase }), color).absolute().top(0).left(0));
  if (!sway) return layer(0);
  return box(div().absolute().top(0).left(0))
    .child(div().absolute().top(0).left(0).size_full().child(layer(0)).loop("opacity", { from: 1, to: 0, period: sway }))
    .child(div().absolute().top(0).left(0).size_full().child(layer(Math.PI)).loop("opacity", { from: 0, to: 1, period: sway }));
}

// The outline as an overlay filling a w×h box (the box must be relative). `sway` cross-fades it with
// its half-wave-shifted twin, so the waves seem to rock without redrawing.
export function wavyOutline(w, h, color, opts = {}) {
  // (Too small to draw: an empty box, never null: callers hand it straight to .child().)
  if (!(w > 8 && h > 8)) return div();
  const { sway = 0, ...shape } = opts;
  const layer = (phase) => window.paint_path(wavyPath(w, h, { ...shape, phase }), color).absolute().top(0).left(0).w(Math.round(w)).h(Math.round(h));
  if (!sway) return layer(0);
  return div().absolute().top(0).left(0).w(Math.round(w)).h(Math.round(h))
    .child(div().absolute().top(0).left(0).size_full().child(layer(0)).loop("opacity", { from: 1, to: 0, period: sway }))
    .child(div().absolute().top(0).left(0).size_full().child(layer(Math.PI)).loop("opacity", { from: 0, to: 1, period: sway }));
}


// Wraps `el` in a squiggle sized to it: it measures itself into `sizes[key]` (a plain object kept on
// the view) and draws the wavy outline once it knows its size. `el` gets relative().
export function squiggled(el, key, sizes, color, opts = {}) {
  const sz = sizes[key];
  return el.relative()
    .on_size_change((size, cx) => {
      const o = sizes[key];
      if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { sizes[key] = { w: size.width, h: size.height }; cx.notify(); }
    })
    .when(Boolean(sz), (e) => e.child(wavyOutline(sz.w, sz.h, color, { r: 12, inset: 1.5, amp: 1.1, period: 12, ...opts })));
}

// A wavy rail down the left of `el` (a list hanging off a squiggle), sized to its height.
export function railed(el, key, sizes, color) {
  const sz = sizes[key];
  return el.relative().pl(16)
    .on_size_change((size, cx) => {
      const o = sizes[key];
      if (!o || Math.abs(o.h - size.height) > 0.5) { sizes[key] = { w: size.width, h: size.height }; cx.notify(); }
    })
    .when(Boolean(sz), (e) => e.child(div().absolute().top(0).left(2).child(wavyLine(sz.h, color, { amp: 2, period: 14, width: 1.5 }))));
}

// "Working…": three little squiggle dots (a filled dot in a wavy ring), each breathing and rocking on
// its own beat so they ripple rather than blink together.
export function squiggleDots(color) {
  const dot = (i) => div().relative().size(16).flex().items_center().justify_center()
    .loop("opacity", { from: 0.3, to: 1, period: 900 + i * 180 })
    .child(div().size(6).rounded_full().bg(color))
    .child(wavyOutline(16, 16, color + "cc", { r: 8, inset: 2, amp: 0.9, period: 6, width: 1.5, sway: 600 + i * 140 }));
  return div().flex().items_center().gap(4).child(dot(0)).child(dot(1)).child(dot(2));
}
