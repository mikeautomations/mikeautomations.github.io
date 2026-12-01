// Payout approval checklist (process template). Runs in the browser; nothing is sent anywhere. Used by the English page and by
// the Hebrew twin (the page puts its labels and items in <script type="application/json" id="po-data"> and an empty
// <div id="po-app">). Pure part: pick() chooses the items for the answers; csv() writes a BOM-prefixed CSV that Excel and Google Sheets open.
(function (root) {
  "use strict";
  /** Items for the answers. state = { picks: [selected option values], flags: {id: bool} }. An item shows when all of its "all" flags are on and, if it has "any", at least one of those. */
  function pick(items, state) {
    const on = {};
    (state.picks || []).forEach((v) => { on[v] = true; });
    Object.keys(state.flags || {}).forEach((k) => { if (state.flags[k]) on[k] = true; });
    return items.filter((it) => (!it.all || it.all.every((f) => on[f])) && (!it.any || it.any.some((f) => on[f])));
  }
  const q = (v) => { const s = String(v == null ? "" : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function csv(rows) { return "﻿" + rows.map((r) => r.map(q).join(",")).join("\r\n") + "\r\n"; }
  root.PayoutChecklist = { pick, csv };
  if (typeof document === "undefined") return;
  const app = document.getElementById("po-app"), dataEl = document.getElementById("po-data");
  if (!app || !dataEl) return;
  let DATA; try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const UI = DATA.ui, GROUPS = UI.groups;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const button = (c, x) => { const b = el("button", c, x); b.type = "button"; return b; };
  let uid = 0;
  const field = (label, control) => { const w = el("div", "ft-field gp-field"), l = el("label", null, label); control.id = "po-f" + ++uid; l.htmlFor = control.id; w.append(l, control); return w; };
  const select = (opts) => { const s = el("select"); opts.forEach(([v, l]) => { const o = el("option", null, l); o.value = v; s.append(o); }); return s; };

  const selects = UI.selects.map((d) => ({ d, node: select(d.options) }));
  const refIn = el("input"); refIn.type = "text"; refIn.maxLength = 60; refIn.placeholder = UI.refPlaceholder;
  const form = el("div", "ft-box gp-form"); form.append(el("h2", "gp-h", UI.formTitle));
  selects.forEach((s) => form.append(field(s.d.label, s.node)));
  const boxes = {}; const set = el("fieldset", "nw-cols");
  UI.flags.forEach((f) => { const l = el("label", "nw-check"), i = el("input"); i.type = "checkbox"; boxes[f.id] = i; l.append(i, document.createTextNode(" " + f.label)); set.append(l); });
  form.append(set, field(UI.ref, refIn));

  const paper = el("div", "rc-paper dm-paper pc-paper"); paper.setAttribute("aria-live", "polite");
  const stage = el("div", "rc-stage"); stage.append(paper);
  const pdf = button("try-btn try-btn-primary rc-btn", UI.pdf), cp = button("try-btn rc-btn", UI.copy), dl = button("try-btn rc-btn", UI.csv);
  const acts = el("div", "rc-acts"); acts.append(pdf, cp, dl);
  const hint = el("p", "gp-hint", UI.hint);
  const prev = el("section", "gp-card"); prev.append(el("h2", "gp-h", UI.previewTitle), stage, acts, hint);
  const side = el("div", "gp-side"); side.append(prev);
  const grid = el("div", "gp-grid"); grid.append(form, side);
  app.textContent = ""; app.append(grid);

  const owners = {}; // item id -> text typed in the "who checks" box, kept when the answers change
  const state = () => { const flags = {}; Object.keys(boxes).forEach((k) => { flags[k] = boxes[k].checked; }); return { picks: selects.map((s) => s.node.value), flags }; };
  let current = [];
  function render() {
    current = pick(DATA.items, state());
    paper.textContent = "";
    const head = el("div", "rc-head"); head.append(el("p", "rc-biz", UI.title), el("p", "rc-title", UI.count.replace("{n}", String(current.length)))); paper.append(head);
    if (refIn.value.trim()) paper.append(el("p", "po-ref", UI.ref + ": " + refIn.value.trim()));
    GROUPS.forEach(([gid, glabel]) => {
      const rows = current.filter((it) => it.group === gid);
      if (!rows.length) return;
      paper.append(el("h3", "po-group", glabel));
      const ul = el("ul", "pc-list");
      rows.forEach((it) => {
        const li = el("li", "po-row"), box = el("span", "pc-box", "☐"); box.setAttribute("aria-hidden", "true");
        const who = el("input", "po-owner"); who.type = "text"; who.maxLength = 60; who.placeholder = UI.ownerPlaceholder; who.value = owners[it.id] || "";
        who.setAttribute("aria-label", UI.ownerLabel + ": " + it.text);
        who.addEventListener("input", () => { owners[it.id] = who.value; });
        li.append(box, el("span", "pc-text", it.text), who); ul.append(li);
      });
      paper.append(ul);
    });
    paper.append(el("p", "rc-note", DATA.note));
  }
  const asText = () => {
    const lines = [UI.title];
    if (refIn.value.trim()) lines.push(UI.ref + ": " + refIn.value.trim());
    GROUPS.forEach(([gid, glabel]) => {
      const rows = current.filter((it) => it.group === gid);
      if (!rows.length) return;
      lines.push("", glabel);
      rows.forEach((it) => { lines.push("[ ] " + it.text + " (" + UI.ownerLabel + ": " + (owners[it.id] || "") + ")"); });
    });
    lines.push("", DATA.note);
    return lines.join("\n");
  };
  form.addEventListener("input", render); form.addEventListener("change", render);
  pdf.addEventListener("click", () => { render(); const old = document.title; document.title = UI.title; const restore = () => { document.title = old; window.removeEventListener("afterprint", restore); }; window.addEventListener("afterprint", restore); window.print(); setTimeout(restore, 2000); });
  cp.addEventListener("click", async () => { const s = asText(); try { await navigator.clipboard.writeText(s); } catch (e) { const t = el("textarea"); t.value = s; document.body.append(t); t.select(); try { document.execCommand("copy"); } catch (e2) {} t.remove(); } const o = cp.textContent; cp.textContent = UI.copied; setTimeout(() => { cp.textContent = o; }, 1500); });
  dl.addEventListener("click", () => {
    const label = {}; GROUPS.forEach(([gid, glabel]) => { label[gid] = glabel; });
    const rows = [UI.csvHead].concat(current.map((it) => ["", label[it.group] || "", it.text, owners[it.id] || ""]));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv;charset=utf-8" })); a.download = UI.csvName;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  render();
})(typeof globalThis !== "undefined" ? globalThis : this);
