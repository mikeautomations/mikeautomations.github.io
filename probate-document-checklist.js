// Probate document checklist (England and Wales). Runs in the browser; nothing is sent anywhere. The page puts its labels,
// items and sources in <script type="application/json" id="pc-data"> and an empty <div id="pc-app">.
// Pure part: pick() chooses the items for the answers; csv() writes a BOM-prefixed CSV that Excel and Google Sheets open.
(function (root) {
  "use strict";
  /** Items for the answers. state = { will: "will"|"nowill", route: "online"|"post", flags: {id: bool} }. */
  function pick(items, state) {
    const on = {}; on[state.will] = true; on[state.route] = true;
    Object.keys(state.flags || {}).forEach((k) => { if (state.flags[k]) on[k] = true; });
    return items.filter((it) => (!it.all || it.all.every((f) => on[f])) && (!it.any || it.any.some((f) => on[f])));
  }
  const q = (v) => { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function csv(rows) { return "﻿" + rows.map((r) => r.map(q).join(",")).join("\r\n") + "\r\n"; }
  root.Probate = { pick, csv };
  if (typeof document === "undefined") return;
  const app = document.getElementById("pc-app"), dataEl = document.getElementById("pc-data");
  if (!app || !dataEl) return;
  let DATA; try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const UI = DATA.ui, srcTitle = {}; DATA.sources.forEach((s, i) => { srcTitle[s.id] = { n: i + 1, t: s.title, u: s.url }; });
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const button = (c, x) => { const b = el("button", c, x); b.type = "button"; return b; };
  let uid = 0;
  const field = (label, control) => { const w = el("div", "ft-field gp-field"), l = el("label", null, label); control.id = "pc-f" + ++uid; l.htmlFor = control.id; w.append(l, control); return w; };
  const select = (opts) => { const s = el("select"); opts.forEach(([v, l]) => { const o = el("option", null, l); o.value = v; s.append(o); }); return s; };

  const will = select(UI.will.options), route = select(UI.route.options);
  const form = el("div", "ft-box gp-form"); form.append(el("h2", "gp-h", UI.formTitle), field(UI.will.label, will), field(UI.route.label, route));
  const boxes = {}; const set = el("fieldset", "nw-cols");
  UI.flags.forEach((f) => { const l = el("label", "nw-check"), i = el("input"); i.type = "checkbox"; boxes[f.id] = i; l.append(i, document.createTextNode(" " + f.label)); set.append(l); });
  form.append(set);

  const paper = el("div", "rc-paper dm-paper pc-paper"); paper.setAttribute("aria-live", "polite");
  const stage = el("div", "rc-stage"); stage.append(paper);
  const pdf = button("try-btn try-btn-primary rc-btn", UI.pdf), cp = button("try-btn rc-btn", UI.copy), dl = button("try-btn rc-btn", UI.csv);
  const acts = el("div", "rc-acts"); acts.append(pdf, cp, dl);
  const hint = el("p", "gp-hint", UI.hint.replace("{date}", DATA.checked));
  const prev = el("section", "gp-card"); prev.append(el("h2", "gp-h", UI.previewTitle), stage, acts, hint);
  const side = el("div", "gp-side"); side.append(prev);
  const grid = el("div", "gp-grid"); grid.append(form, side);
  app.textContent = ""; app.append(grid);

  const state = () => { const flags = {}; Object.keys(boxes).forEach((k) => { flags[k] = boxes[k].checked; }); return { will: will.value, route: route.value, flags }; };
  let current = [];
  function render() {
    current = pick(DATA.items, state());
    paper.textContent = "";
    const head = el("div", "rc-head"); head.append(el("p", "rc-biz", UI.title), el("p", "rc-title", UI.count.replace("{n}", String(current.length)))); paper.append(head);
    const ul = el("ul", "pc-list");
    current.forEach((it) => { const li = el("li"), box = el("span", "pc-box", "☐"); box.setAttribute("aria-hidden", "true"); const s = srcTitle[it.src]; li.append(box, el("span", "pc-text", it.text), el("sup", "pc-src", s ? String(s.n) : "")); ul.append(li); });
    paper.append(ul);
    const used = []; current.forEach((it) => { if (used.indexOf(it.src) < 0) used.push(it.src); });
    const srcs = el("ol", "pc-sources"); DATA.sources.forEach((s) => { if (used.indexOf(s.id) >= 0) { const li = el("li"); li.value = srcTitle[s.id].n; li.append(document.createTextNode(s.title + ": " + s.url)); srcs.append(li); } });
    paper.append(el("p", "rc-note", UI.checkedLine.replace("{date}", DATA.checked)), srcs);
  }
  const asText = () => UI.title + "\n\n" + current.map((it) => "[ ] " + it.text + " (" + UI.source + " " + (srcTitle[it.src] ? srcTitle[it.src].n : "") + ")").join("\n") + "\n\n" + UI.checkedLine.replace("{date}", DATA.checked) + "\n" + DATA.sources.map((s, i) => (i + 1) + ". " + s.title + ": " + s.url).join("\n");
  form.addEventListener("input", render); form.addEventListener("change", render);
  pdf.addEventListener("click", () => { render(); const old = document.title; document.title = UI.title; const restore = () => { document.title = old; window.removeEventListener("afterprint", restore); }; window.addEventListener("afterprint", restore); window.print(); setTimeout(restore, 2000); });
  cp.addEventListener("click", async () => { const s = asText(); try { await navigator.clipboard.writeText(s); } catch (e) { const t = el("textarea"); t.value = s; document.body.append(t); t.select(); try { document.execCommand("copy"); } catch (e2) {} t.remove(); } const o = cp.textContent; cp.textContent = UI.copied; setTimeout(() => { cp.textContent = o; }, 1500); });
  dl.addEventListener("click", () => {
    const rows = [["Done", "Item", "Source"]].concat(current.map((it) => ["", it.text, srcTitle[it.src] ? srcTitle[it.src].u : ""]));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv;charset=utf-8" })); a.download = "probate-document-checklist.csv";
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  render();
})(typeof globalThis !== "undefined" ? globalThis : this);
