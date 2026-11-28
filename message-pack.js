// Message pack generator (guest messages, client document requests). Runs in the browser; nothing is sent anywhere.
// The page puts its labels, fields and templates in <script type="application/json" id="mp-data"> and an empty <div id="mp-app">.
// Template syntax: <field> fills a field (or its fallback), {?field:text} only when that field is filled in,
// {!field:text} only when it is empty. An optional select (DATA.select) adds its option's vars as extra tokens.
(function (root) {
  "use strict";
  /** Fills one template. Conditional blocks first, then tokens, then tidy spaces (new lines are kept). */
  function fill(tpl, v) {
    const has = (k) => String(v[k] || "").trim() !== "";
    let s = String(tpl).replace(/\{([?!])(\w+):((?:[^{}]|\{[^{}]*\})*)\}/g, (m, op, k, body) => ((op === "?") === has(k) ? body : ""));
    s = s.replace(/<(\w+)>/g, (m, k) => (k in v ? String(v[k] == null ? "" : v[k]).trim() : m));
    return s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/ ([.,!?:])/g, "$1").trim();
  }
  /** The messages for the current values. v = { tone, select (option id), fields: {id: value} }. */
  function build(data, v) {
    const vars = {};
    (data.fields || []).forEach((f) => { const x = String((v.fields || {})[f.id] || "").trim(); vars[f.id] = x || f.fallback || ""; });
    // Fields that have no fallback stay empty, so conditionals can test them.
    (data.fields || []).forEach((f) => { if (!f.fallback) vars[f.id] = String((v.fields || {})[f.id] || "").trim(); });
    if (data.select) {
      const o = data.select.options.find((x) => x.id === v.select) || data.select.options[0];
      Object.keys(o.vars || {}).forEach((k) => { vars[k] = o.vars[k]; });
    }
    return data.messages.map((m) => ({ id: m.id, title: m.title, when: m.when, text: fill(m.text[v.tone] || m.text.friendly, vars) }));
  }
  root.MessagePack = { fill, build };
  if (typeof document === "undefined") return;
  const app = document.getElementById("mp-app"), dataEl = document.getElementById("mp-data");
  if (!app || !dataEl) return;
  let DATA; try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const UI = DATA.ui;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const button = (c, x) => { const b = el("button", c, x); b.type = "button"; return b; };
  let uid = 0;
  const field = (label, control) => { const w = el("div", "ft-field gp-field"), l = el("label", null, label); control.id = "mp-f" + ++uid; l.htmlFor = control.id; w.append(l, control); return w; };
  const select = (opts) => { const s = el("select"); opts.forEach(([v, l]) => { const o = el("option", null, l); o.value = v; s.append(o); }); return s; };

  const form = el("div", "ft-box gp-form");
  form.append(el("h2", "gp-h", UI.formTitle));
  const inputs = {};
  let sel = null;
  if (DATA.select) { sel = select(DATA.select.options.map((o) => [o.id, o.label])); form.append(field(DATA.select.label, sel)); }
  (DATA.fields || []).forEach((f) => {
    const i = el("input"); i.type = "text"; i.dir = "auto"; i.placeholder = f.placeholder || ""; i.maxLength = f.max || 60;
    if (/link|url/i.test(f.id)) { i.dir = "ltr"; i.inputMode = "url"; }
    inputs[f.id] = i; form.append(field(f.label, i));
  });
  const tone = select(Object.keys(UI.tones).map((k) => [k, UI.tones[k]]));
  form.append(field(UI.tone, tone));

  const list = el("div", "mc-list"); list.setAttribute("aria-live", "polite");
  const all = button("try-btn try-btn-primary rc-btn", UI.copyAll);
  const acts = el("div", "rc-acts"); acts.append(all);
  const card = el("section", "gp-card"); card.append(el("h2", "gp-h", UI.outTitle), list, acts, el("p", "gp-hint", UI.hint));
  const side = el("div", "gp-side"); side.append(card);
  const grid = el("div", "gp-grid"); grid.append(form, side);
  app.textContent = ""; app.append(grid);

  let current = [];
  const copy = async (s, btn) => {
    try { await navigator.clipboard.writeText(s); }
    catch (e) { const t = el("textarea"); t.value = s; document.body.append(t); t.select(); try { document.execCommand("copy"); } catch (e2) {} t.remove(); }
    const old = btn.textContent; btn.textContent = UI.copied; setTimeout(() => { btn.textContent = old; }, 1500);
  };
  function render() {
    const fields = {}; Object.keys(inputs).forEach((k) => { fields[k] = inputs[k].value; });
    current = build(DATA, { tone: tone.value, select: sel ? sel.value : "", fields });
    list.textContent = "";
    current.forEach((m) => {
      const c = el("article", "mc-msg"), h = el("h3", "mc-h", m.title);
      const when = el("p", "mc-when", UI.sendTime + ": " + m.when);
      const body = el("p", "mc-text", m.text); body.dir = "auto";
      const meta = el("p", "mc-meta", UI.chars.replace("{n}", String(Array.from(m.text).length)));
      const b = button("try-btn rc-btn", UI.copy); b.addEventListener("click", () => copy(m.text, b));
      c.append(h, when, body, meta, b); list.append(c);
    });
  }
  form.addEventListener("input", render); form.addEventListener("change", render);
  all.addEventListener("click", () => copy(current.map((m) => m.title + "\n" + m.text).join("\n\n"), all));
  render();
})(typeof globalThis !== "undefined" ? globalThis : this);
