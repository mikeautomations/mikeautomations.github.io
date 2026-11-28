// Missed-call text-back generator (EN and HE). Runs in the browser; nothing is sent anywhere. The page puts its labels,
// trades and message templates in <script type="application/json" id="mc-data"> and an empty <div id="mc-app">.
// Pure part: fill(), smsParts(), build(). Template syntax: <biz> <job> <ask> <hours> <link>, {?link:text} only when the
// link is filled in, {?hours:text} only when hours are filled in, {!link:text} only when the link is empty.
(function (root) {
  "use strict";
  /** Fills one template. Conditional blocks first, then the plain tokens, then tidy the spacing. */
  function fill(tpl, v) {
    const has = (k) => String(v[k] || "").trim() !== "";
    let s = String(tpl).replace(/\{([?!])(link|hours):([^}]*)\}/g, (m, op, k, body) => ((op === "?") === has(k) ? body : ""));
    s = s.replace(/<(biz|job|ask|hours|link)>/g, (m, k) => String(v[k] || "").trim());
    return s.replace(/\s+/g, " ").replace(/ ([.,!?:])/g, "$1").trim();
  }
  /** Characters and SMS parts: 160 per single text (153 per part when it splits); 70 and 67 when the text has non-GSM characters. */
  function smsParts(text) {
    const n = Array.from(String(text)).length;
    const uni = /[^\x20-\x7E£€\n\r]/.test(text);
    const one = uni ? 70 : 160, part = uni ? 67 : 153;
    return { chars: n, parts: n === 0 ? 0 : n <= one ? 1 : Math.ceil(n / part) };
  }
  /** The five texts for a trade and a tone. */
  function build(data, v) {
    const trade = data.trades.find((t) => t.id === v.trade) || data.trades[0];
    const vars = { biz: v.biz || data.ui.business.example, job: trade.job, ask: trade.ask, hours: v.hours, link: v.link };
    return data.messages.map((m) => {
      let text = fill(m.text[v.tone] || m.text.friendly, vars);
      if (v.optout && m.id !== "details") text += " " + data.ui.optoutText;
      return { id: m.id, title: m.title, when: m.when, text };
    });
  }
  root.MissedCall = { fill, smsParts, build };
  if (typeof document === "undefined") return;
  const app = document.getElementById("mc-app"), dataEl = document.getElementById("mc-data");
  if (!app || !dataEl) return;
  let DATA; try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const UI = DATA.ui;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const button = (c, x) => { const b = el("button", c, x); b.type = "button"; return b; };
  let uid = 0;
  const field = (label, control) => { const w = el("div", "ft-field gp-field"), l = el("label", null, label); control.id = "mc-f" + ++uid; l.htmlFor = control.id; w.append(l, control); return w; };
  const text = (ph, max) => { const c = el("input"); c.type = "text"; c.dir = "auto"; c.placeholder = ph || ""; c.maxLength = max || 80; return c; };
  const select = (opts) => { const s = el("select"); opts.forEach(([v, l]) => { const o = el("option", null, l); o.value = v; s.append(o); }); return s; };

  const biz = text(UI.business.placeholder, 60);
  const trade = select(DATA.trades.map((t) => [t.id, t.label]));
  const tone = select(Object.keys(UI.tones).map((k) => [k, UI.tones[k]]));
  const link = text(UI.link.placeholder, 120); link.dir = "ltr"; link.inputMode = "url";
  const hours = text(UI.hours.placeholder, 80);
  const opt = el("input"); opt.type = "checkbox";
  const optLab = el("label", "nw-check"); optLab.append(opt, document.createTextNode(" " + UI.optout));
  const form = el("div", "ft-box gp-form");
  form.append(el("h2", "gp-h", UI.formTitle), field(UI.business.label, biz), field(UI.trade, trade), field(UI.tone, tone), field(UI.link.label, link), field(UI.hours.label, hours), optLab);

  const list = el("div", "mc-list"); list.setAttribute("aria-live", "polite");
  const all = button("try-btn try-btn-primary rc-btn", UI.copyAll);
  const card = el("section", "gp-card"); card.append(el("h2", "gp-h", UI.outTitle), list, el("div", "rc-acts"), el("p", "gp-hint", UI.hint));
  card.querySelector(".rc-acts").append(all);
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
    current = build(DATA, { biz: biz.value.trim(), trade: trade.value, tone: tone.value, link: link.value.trim(), hours: hours.value.trim(), optout: opt.checked });
    list.textContent = "";
    current.forEach((m) => {
      const c = el("article", "mc-msg"), h = el("h3", "mc-h", m.title);
      const when = el("p", "mc-when", UI.sendTime + ": " + m.when);
      const body = el("p", "mc-text", m.text); body.dir = "auto";
      const sp = smsParts(m.text);
      const meta = el("p", "mc-meta", UI.chars.replace("{n}", String(sp.chars)).replace("{s}", String(sp.parts)));
      const b = button("try-btn rc-btn", UI.copy); b.addEventListener("click", () => copy(m.text, b));
      c.append(h, when, body, meta, b); list.append(c);
    });
  }
  form.addEventListener("input", render); form.addEventListener("change", render);
  all.addEventListener("click", () => copy(current.map((m) => m.title + "\n" + m.text).join("\n\n"), all));
  render();
})(typeof globalThis !== "undefined" ? globalThis : this);
