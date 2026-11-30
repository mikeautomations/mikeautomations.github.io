// /en/reconciliation-time-calculator/ client logic. Progressive enhancement: the page explains the sum without JS.
// No dependencies, no network requests, no cookies, no storage: nothing typed here leaves the device.
// PART 1 is a copy of parseNum, reconTime, fmtHours and fmtMoney in src/app/landing/data/tools/reconciliation-calc.ts with the
// types removed; tests/tools-recon-time.test.ts loads this file in a sandbox and checks both copies agree.
// It shows the cost of the manual time only. It never estimates a saving.
(function (root) {
  "use strict";

  // ---------- PART 1: pure logic (keep identical to reconciliation-calc.ts) ----------
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  function parseNum(v) {
    if (typeof v === "number") return Number.isFinite(v) && v > 0 && v < 1e9 ? v : 0;
    const s = String(v == null ? "" : v).replace(/[,\s]/g, "");
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return 0;
    const n = Number(s);
    return Number.isFinite(n) && n < 1e9 ? n : 0;
  }

  function reconTime(sources, hourlyValue, fallbackName) {
    const fb = fallbackName == null ? "Source" : fallbackName;
    const rows = [];
    (sources || []).slice(0, 6).forEach((s, i) => {
      const recs = parseNum(s.recs);
      const mins = parseNum(s.mins);
      const breaks = parseNum(s.breaks);
      const breakMins = parseNum(s.breakMins);
      const matchMinutes = recs * mins;
      const breakMinutesTotal = recs * breaks * breakMins;
      const monthlyMinutes = matchMinutes + breakMinutesTotal;
      if (monthlyMinutes <= 0) return;
      const name = String(s.name == null ? "" : s.name).trim() || fb + " " + (i + 1);
      rows.push({ name, recs, mins, breaks, breakMins, monthlyMinutes, monthlyHours: round2(monthlyMinutes / 60), matchMinutes, breakMinutesTotal, share: 0 });
    });
    const total = rows.reduce((a, r) => a + r.monthlyMinutes, 0);
    const breakTotal = rows.reduce((a, r) => a + r.breakMinutesTotal, 0);
    for (const r of rows) r.share = total > 0 ? Math.round((r.monthlyMinutes / total) * 100) : 0;
    const top = rows.map((r, i) => ({ r, i })).sort((a, b) => b.r.monthlyMinutes - a.r.monthlyMinutes || a.i - b.i).slice(0, 3).map((x) => x.r);
    const hourly = parseNum(hourlyValue);
    const monthlyHoursExact = total / 60;
    const breakShare = total > 0 ? Math.round((breakTotal / total) * 100) : 0;
    return {
      rows,
      top,
      totalMinutesPerMonth: total,
      monthlyHours: round2(monthlyHoursExact),
      yearlyHours: round2(monthlyHoursExact * 12),
      breakShare,
      matchShare: total > 0 ? 100 - breakShare : 0,
      hourly,
      hasCost: hourly > 0 && total > 0,
      monthlyCost: round2(monthlyHoursExact * hourly),
      yearlyCost: round2(monthlyHoursExact * 12 * hourly),
    };
  }

  function fmtHours(n) {
    return String(Math.round(n * 10) / 10);
  }

  function fmtMoney(n) {
    const neg = n < 0;
    return (neg ? "-" : "") + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  // ---------- end PART 1 ----------

  root.ReconTime = { parseNum, reconTime, fmtHours, fmtMoney };

  // ---------- PART 2: the page ----------
  if (typeof document === "undefined") return;
  const app = document.getElementById("rtc-app");
  const dataEl = document.getElementById("rtc-data");
  if (!app || !dataEl) return;
  let DATA;
  try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const MAX = DATA.max || 6;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (text, primary) => {
    const b = el("button", "try-btn" + (primary ? " try-btn-primary" : ""), text);
    b.type = "button";
    return b;
  };
  let uid = 0;
  function field(label, input, hint) {
    const id = "rtc-f" + ++uid;
    const wrap = el("div", "ft-field");
    const lab = el("label", null, label);
    lab.htmlFor = id;
    lab.id = id + "-l";
    input.id = id;
    wrap.append(lab, input);
    if (hint) {
      const h = el("p", "ft-hint", hint);
      h.id = id + "-hint";
      input.setAttribute("aria-describedby", h.id);
      wrap.append(h);
    }
    return { wrap, input, label: lab };
  }
  const textInput = (extra) => {
    const i = el("input");
    i.type = "text";
    if (extra) Object.assign(i, extra);
    return i;
  };

  app.textContent = "";

  const blank = () => ({ name: "", recs: "", mins: "", breaks: "", breakMins: "" });
  // The rows survive a re-render (add, remove); typing only updates the results.
  const sources = [blank()];

  const boxSources = el("section", "ft-box");
  boxSources.setAttribute("aria-labelledby", "rtc-h-sources");
  const hSources = el("h2", "lx-h3", "Your reconciliations");
  hSources.id = "rtc-h-sources";
  const quickLabel = el("p", "ft-hint", "Quick add (up to " + MAX + " sources):");
  quickLabel.id = "rtc-quick";
  const quickRow = el("div", "try-controls");
  quickRow.setAttribute("role", "group");
  quickRow.setAttribute("aria-labelledby", "rtc-quick");
  const lines = el("div", "ft-lines");
  const addRow = el("div", "try-controls");
  const btnAdd = button("Add a source");
  const addStatus = el("p", "ft-hint");
  addStatus.setAttribute("aria-live", "polite");
  addRow.append(btnAdd);
  boxSources.append(hSources, quickLabel, quickRow, lines, addRow, addStatus);

  const boxValue = el("section", "ft-box");
  boxValue.setAttribute("aria-labelledby", "rtc-h-value");
  const hValue = el("h2", "lx-h3", "What an hour is worth");
  hValue.id = "rtc-h-value";
  const fHourly = field("Hourly value", textInput({ autocomplete: "off", inputMode: "decimal" }), "What an hour of the person doing this work costs, including employer costs. Left empty, only the hours are shown.");
  const curSelect = el("select");
  for (const c of DATA.currencies) {
    const o = el("option", null, c.label);
    o.value = c.symbol;
    curSelect.append(o);
  }
  const fCur = field("Currency", curSelect);
  const gValue = el("div", "ft-grid");
  gValue.append(fHourly.wrap, fCur.wrap);
  boxValue.append(hValue, gValue);

  const boxOut = el("section", "ft-box");
  boxOut.setAttribute("aria-labelledby", "rtc-h-out");
  const hOut = el("h2", "lx-h3", "What it adds up to");
  hOut.id = "rtc-h-out";
  const results = el("div", "ft-msg");
  results.setAttribute("aria-live", "polite");
  boxOut.append(hOut, results);

  app.append(boxSources, boxValue, boxOut);

  function renderRows(focusIndex) {
    lines.textContent = "";
    sources.forEach((s, i) => {
      const src = el("div", "ft-src");
      src.style.display = "grid";
      src.style.gap = "0.5rem";
      const line = el("div", "ft-line");
      const fName = field("Source " + (i + 1), textInput({ autocomplete: "off", maxLength: 60, value: s.name }));
      const fRecs = field("Reconciliations per month", textInput({ autocomplete: "off", inputMode: "decimal", value: s.recs }));
      const fMin = field("Minutes to match each", textInput({ autocomplete: "off", inputMode: "decimal", value: s.mins }));
      const rm = button("Remove");
      rm.setAttribute("aria-label", "Remove source " + (i + 1));
      const grid = el("div", "ft-grid");
      const fBreaks = field("Breaks per reconciliation", textInput({ autocomplete: "off", inputMode: "decimal", value: s.breaks }));
      const fBreakMins = field("Minutes to investigate each break", textInput({ autocomplete: "off", inputMode: "decimal", value: s.breakMins }));
      for (const f of [fRecs, fMin, fBreaks, fBreakMins]) f.input.setAttribute("aria-describedby", fName.label.id);
      fName.input.addEventListener("input", () => { s.name = fName.input.value; update(); });
      fRecs.input.addEventListener("input", () => { s.recs = fRecs.input.value; update(); });
      fMin.input.addEventListener("input", () => { s.mins = fMin.input.value; update(); });
      fBreaks.input.addEventListener("input", () => { s.breaks = fBreaks.input.value; update(); });
      fBreakMins.input.addEventListener("input", () => { s.breakMins = fBreakMins.input.value; update(); });
      rm.addEventListener("click", () => {
        sources.splice(i, 1);
        if (!sources.length) sources.push(blank());
        addStatus.textContent = "Source removed.";
        renderRows(Math.min(i, sources.length - 1));
        update();
      });
      line.append(fName.wrap, fRecs.wrap, fMin.wrap, rm);
      grid.append(fBreaks.wrap, fBreakMins.wrap);
      src.append(line, grid);
      lines.append(src);
      if (focusIndex === i) fRecs.input.focus();
    });
    btnAdd.disabled = sources.length >= MAX;
  }

  const isEmpty = (s) => !s.name.trim() && !String(s.recs).trim() && !String(s.mins).trim() && !String(s.breaks).trim() && !String(s.breakMins).trim();
  function addSource(name) {
    addStatus.textContent = "";
    if (name) {
      const empty = sources.findIndex(isEmpty);
      if (empty >= 0) { sources[empty].name = name; renderRows(empty); update(); return; }
    }
    if (sources.length >= MAX) { addStatus.textContent = "Six sources is the most this calculator takes."; return; }
    const s = blank();
    s.name = name || "";
    sources.push(s);
    renderRows(sources.length - 1);
    update();
  }

  for (const p of DATA.presets) {
    const b = button(p);
    b.addEventListener("click", () => addSource(p));
    quickRow.append(b);
  }
  btnAdd.addEventListener("click", () => addSource(""));

  const cell = (tag, text) => el(tag, null, text);
  function tableRow(th, td) {
    const tr = el("tr");
    const h = el("th", null, th);
    h.scope = "row";
    tr.append(h, cell("td", td));
    return tr;
  }
  const hoursText = (n) => fmtHours(n) + (fmtHours(n) === "1" ? " hour" : " hours");

  function update() {
    const sym = curSelect.value;
    const money = (n) => sym + fmtMoney(n);
    const r = reconTime(sources, fHourly.input.value, "Source");
    results.textContent = "";
    if (!r.rows.length) {
      results.append(el("p", "ft-hint", "Add how often you reconcile a source and the minutes it takes to match, or the breaks you investigate, and your totals appear here."));
      return;
    }
    results.append(el("p", "ft-out ft-subject", "In total: " + hoursText(r.monthlyHours) + " a month on these reconciliations."));

    const t1 = el("table", "ft-when");
    const b1 = el("tbody");
    b1.append(tableRow("Hours per month", hoursText(r.monthlyHours)), tableRow("Hours per year", hoursText(r.yearlyHours)));
    if (r.hasCost) b1.append(tableRow("Cost per month", money(r.monthlyCost)), tableRow("Cost per year", money(r.yearlyCost)));
    b1.append(tableRow("Time on breaks", r.breakShare + "%"), tableRow("Time on matching", r.matchShare + "%"));
    t1.append(b1);
    results.append(t1);
    if (!r.hasCost) results.append(el("p", "ft-hint", "Add an hourly value to see what this time costs."));

    results.append(el("h3", "lx-h3", "Top " + r.top.length + (r.top.length === 1 ? " source by time" : " sources by time")));
    const t2 = el("table", "ft-when");
    const head = el("thead");
    const hr = el("tr");
    for (const h of ["Source", "Per month", "Share"]) { const th = el("th", null, h); th.scope = "col"; hr.append(th); }
    head.append(hr);
    const b2 = el("tbody");
    for (const t of r.top) {
      const tr = el("tr");
      const name = cell("td", t.name);
      name.style.overflowWrap = "anywhere";
      tr.append(name, cell("td", hoursText(t.monthlyHours)), cell("td", t.share + "%"));
      b2.append(tr);
    }
    t2.append(head, b2);
    results.append(t2);
    results.append(el("p", "ft-hint", "This is the cost of the time spent on these reconciliations, based on the numbers you entered. It is not a promise of any saving."));
  }

  fHourly.input.addEventListener("input", update);
  curSelect.addEventListener("change", update);
  if (DATA.example) {
    sources.length = 0;
    DATA.example.sources.forEach((s) => sources.push({ name: s.name, recs: String(s.recs), mins: String(s.mins), breaks: String(s.breaks), breakMins: String(s.breakMins) }));
    fHourly.input.value = String(DATA.example.hourly);
  }
  renderRows(-1);
  update();
})(typeof window !== "undefined" ? window : globalThis);
