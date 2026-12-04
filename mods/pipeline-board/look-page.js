// Runs inside a web page in Hive's right panel (Herdr's web.eval): finds `quote` (a control's label
// first: button, link, menu item, tab, field; else the page's text), scrolls it to the middle and marks
// it with a gold highlighter band (and `say` as a caption). The marks are boxes over the page, redrawn
// each frame from where the match is, so they follow any scrolling and never edit the page.
// quote null: clear the marks. Returns "pointed", "cleared" or "not on the page".
(function (quote, say) {
  const GOLD = "242, 179, 61";
  window.__hiveLook?.stop();
  document.querySelectorAll(".hive-look").forEach((n) => { n.style.opacity = "0"; setTimeout(() => n.remove(), 250); });
  if (quote == null) return "cleared";
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const q = norm(quote);
  if (!q) return "not on the page";
  const shown = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };

  // A control by its label: exact first, then containing.
  const CONTROLS = "button, a, summary, label, input, textarea, select, [role=button], [role=link], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch], [role=treeitem]";
  const labels = (el) => [el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("placeholder"), el.innerText, el.value].map(norm).filter(Boolean);
  const controls = [...document.querySelectorAll(CONTROLS)].filter(shown);
  const control = controls.find((el) => labels(el).includes(q)) ?? controls.find((el) => labels(el).some((l) => l.includes(q) && l.length < q.length * 3));

  // Else the text: the page's visible text, whitespace loosened, mapped back to its text nodes.
  let range = null;
  if (!control) {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let flat = "";
    const at = []; // at[i]: [text node, offset] of flat[i]
    for (let n; (n = walk.nextNode());) {
      if (!n.parentElement || !shown(n.parentElement)) continue;
      nodes.push(n);
      for (let i = 0; i < n.data.length; i++) {
        const c = n.data[i];
        if (/\s/.test(c)) { if (!flat || flat.endsWith(" ")) continue; flat += " "; }
        else flat += c.toLowerCase();
        at.push([n, i]);
      }
      if (flat && !flat.endsWith(" ")) { flat += " "; at.push([n, n.data.length]); }
    }
    const i = flat.indexOf(q);
    if (i < 0) return "not on the page";
    const [sn, so] = at[i], [en, eo] = at[i + q.length - 1];
    range = document.createRange();
    range.setStart(sn, so);
    range.setEnd(en, Math.min(eo + 1, en.data.length));
  }

  (control ?? range.startContainer.parentElement).scrollIntoView({ block: "center", behavior: "smooth" });

  // The marks: one band per line of the match (a control: one box round it), and the caption under the first.
  const layer = document.createElement("div");
  layer.className = "hive-look";
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;transition:opacity .25s;";
  document.documentElement.appendChild(layer);
  const tag = say ? document.createElement("div") : null;
  if (tag) {
    tag.textContent = say;
    tag.style.cssText = "position:fixed;max-width:320px;padding:6px 10px;border-radius:8px;background:#262626;color:#fafafa;"
      + "font:500 13px/1.35 -apple-system,system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);border:1px solid rgba(" + GOLD + ",.6);";
    layer.appendChild(tag);
  }
  const start = performance.now();
  let frame = 0, live = true;
  const draw = () => {
    if (!live) return;
    const rects = control ? [control.getBoundingClientRect()] : [...range.getClientRects()];
    const pulse = Math.max(0, 1 - (performance.now() - start) / 900); // a short pulse, then steady
    [...layer.querySelectorAll(".hive-band")].forEach((b) => b.remove());
    for (const r of rects) {
      if (r.width < 1) continue;
      const b = document.createElement("div");
      b.className = "hive-band";
      const pad = control ? 4 : 2;
      b.style.cssText = `position:fixed;left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;`
        + `border-radius:${control ? 8 : 3}px;background:rgba(${GOLD},${control ? 0.12 : 0.32});`
        + `box-shadow:0 0 0 ${control ? 2 : 0}px rgba(${GOLD},.9),0 0 ${pulse * 18}px ${pulse * 6}px rgba(${GOLD},${pulse * 0.6});`;
      layer.insertBefore(b, tag);
    }
    const first = rects.find((r) => r.width >= 1);
    if (tag && first) { tag.style.left = `${Math.max(8, first.left)}px`; tag.style.top = `${first.bottom + 8}px`; }
    frame = requestAnimationFrame(draw);
  };
  draw();
  window.__hiveLook = { stop() { live = false; cancelAnimationFrame(frame); } };
  return "pointed";
})
