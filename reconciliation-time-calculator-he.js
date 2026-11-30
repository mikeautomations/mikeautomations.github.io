// /he/reconciliation-time-calculator/ client logic. Needs public/he-tools-core.js first. Progressive enhancement: the page explains
// the sum without JS. No dependencies, no network requests, no cookies, no storage: nothing typed here leaves the device.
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

  root.HeReconTime = { parseNum, reconTime, fmtHours, fmtMoney };

  // ---------- PART 2: the page ----------
  if (typeof document === "undefined") return;
  const T = root.HeTools;
  const app = document.getElementById("hrtc-app");
  const dataEl = document.getElementById("hrtc-data");
  if (!T || !app || !dataEl) return;
  let DATA;
  try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const { el, button, field, textInput } = T;
  const MAX = DATA.max || 6;

  app.textContent = "";

  const blank = () => ({ name: "", recs: "", mins: "", breaks: "", breakMins: "" });
  // The rows survive a re-render (add, remove); typing only updates the results.
  const sources = [blank()];

  const boxSources = el("section", "ht-box");
  boxSources.setAttribute("aria-labelledby", "hrtc-h-sources");
  const hSources = el("h2", "lx-h3", "ההתאמות שלכם");
  hSources.id = "hrtc-h-sources";
  const quickLabel = el("p", "ht-hint", "הוספה מהירה (עד " + MAX + " מקורות):");
  quickLabel.id = "hrtc-quick";
  const quickRow = el("div", "try-controls");
  quickRow.setAttribute("role", "group");
  quickRow.setAttribute("aria-labelledby", "hrtc-quick");
  const lines = el("div", "ht-lines");
  const addRow = el("div", "try-controls");
  const btnAdd = button("הוספת מקור");
  const addStatus = el("p", "ht-hint");
  addStatus.setAttribute("aria-live", "polite");
  addRow.append(btnAdd);
  boxSources.append(hSources, quickLabel, quickRow, lines, addRow, addStatus);

  const boxValue = el("section", "ht-box");
  boxValue.setAttribute("aria-labelledby", "hrtc-h-value");
  const hValue = el("h2", "lx-h3", "כמה שווה שעה");
  hValue.id = "hrtc-h-value";
  const fHourly = field("ערך לשעה", textInput("text", "", { autocomplete: "off", inputMode: "decimal" }), "מה ששווה שעה של מי שעושה את העבודה, כולל עלויות מעסיק. אם תשאירו ריק, יוצגו רק השעות.");
  const curSelect = el("select");
  for (const c of DATA.currencies) {
    const o = el("option", null, c.label);
    o.value = c.code;
    curSelect.append(o);
  }
  const fCur = field("מטבע", curSelect);
  const gValue = el("div", "ht-grid");
  gValue.append(fHourly.wrap, fCur.wrap);
  boxValue.append(hValue, gValue);

  const boxOut = el("section", "ht-box");
  boxOut.setAttribute("aria-labelledby", "hrtc-h-out");
  const hOut = el("h2", "lx-h3", "מה יוצא בסך הכול");
  hOut.id = "hrtc-h-out";
  const results = el("div");
  results.style.display = "grid";
  results.style.gap = "0.75rem";
  results.setAttribute("aria-live", "polite");
  boxOut.append(hOut, results);

  app.append(boxSources, boxValue, boxOut);

  function renderRows(focusIndex) {
    lines.textContent = "";
    sources.forEach((s, i) => {
      const src = el("div", "ht-src");
      src.style.display = "grid";
      src.style.gap = "0.5rem";
      const line = el("div", "ht-line");
      const fName = field("מקור " + (i + 1), textInput("text", s.name, { autocomplete: "off", maxLength: 60 }));
      const fRecs = field("התאמות בחודש", textInput("text", s.recs, { autocomplete: "off", inputMode: "decimal" }));
      const fMin = field("דקות להתאמה", textInput("text", s.mins, { autocomplete: "off", inputMode: "decimal" }));
      const rm = button("הסרה");
      rm.setAttribute("aria-label", "הסרה, מקור " + (i + 1));
      const grid = el("div", "ht-grid");
      const fBreaks = field("פערים בכל התאמה", textInput("text", s.breaks, { autocomplete: "off", inputMode: "decimal" }));
      const fBreakMins = field("דקות לחקור כל פער", textInput("text", s.breakMins, { autocomplete: "off", inputMode: "decimal" }));
      const nameLabel = fName.wrap.querySelector("label");
      nameLabel.id = fName.input.id + "-l";
      for (const f of [fRecs, fMin, fBreaks, fBreakMins]) f.input.setAttribute("aria-describedby", nameLabel.id);
      fName.input.addEventListener("input", () => { s.name = fName.input.value; update(); });
      fRecs.input.addEventListener("input", () => { s.recs = fRecs.input.value; update(); });
      fMin.input.addEventListener("input", () => { s.mins = fMin.input.value; update(); });
      fBreaks.input.addEventListener("input", () => { s.breaks = fBreaks.input.value; update(); });
      fBreakMins.input.addEventListener("input", () => { s.breakMins = fBreakMins.input.value; update(); });
      rm.addEventListener("click", () => {
        sources.splice(i, 1);
        if (!sources.length) sources.push(blank());
        addStatus.textContent = "המקור הוסר.";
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
    if (sources.length >= MAX) { addStatus.textContent = "שישה מקורות זה המקסימום במחשבון הזה."; return; }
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
  const hoursText = (n) => {
    const f = fmtHours(n);
    return f === "1" ? "שעה" : f === "2" ? "שעתיים" : f + " שעות";
  };

  function update() {
    const cur = DATA.currencies.find((c) => c.code === curSelect.value) || DATA.currencies[0];
    const money = (n) => (cur.code === "ILS" ? fmtMoney(n) + " ₪" : cur.symbol + fmtMoney(n));
    const r = reconTime(sources, fHourly.input.value, "מקור");
    results.textContent = "";
    if (!r.rows.length) {
      results.append(el("p", "ht-hint", "הוסיפו כמה פעמים בחודש אתם מתאימים מקור וכמה דקות זה לוקח, או את הפערים שאתם חוקרים, והסיכום יופיע כאן."));
      return;
    }
    results.append(el("p", "ht-out ht-subject", "בסך הכול: " + hoursText(r.monthlyHours) + " בחודש על ההתאמות האלה."));

    const t1 = el("table", "ht-when");
    const b1 = el("tbody");
    b1.append(tableRow("שעות בחודש", hoursText(r.monthlyHours)), tableRow("שעות בשנה", hoursText(r.yearlyHours)));
    if (r.hasCost) b1.append(tableRow("עלות בחודש", money(r.monthlyCost)), tableRow("עלות בשנה", money(r.yearlyCost)));
    b1.append(tableRow("זמן על פערים", r.breakShare + "%"), tableRow("זמן על התאמה", r.matchShare + "%"));
    t1.append(b1);
    results.append(t1);
    if (!r.hasCost) results.append(el("p", "ht-hint", "הוסיפו ערך לשעה כדי לראות כמה הזמן הזה עולה."));

    results.append(el("h3", "lx-h3", r.top.length === 1 ? "המקור שלוקח הכי הרבה זמן" : "המקורות שלוקחים הכי הרבה זמן (עד שלושה)"));
    const t2 = el("table", "ht-when");
    const head = el("thead");
    const hr = el("tr");
    for (const h of ["מקור", "בחודש", "חלק מהסך הכול"]) { const th = el("th", null, h); th.scope = "col"; hr.append(th); }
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
    results.append(el("p", "ht-hint", "זו העלות של הזמן שהולך על ההתאמות האלה, לפי המספרים שהזנתם. זו לא הבטחה לשום חיסכון."));
  }

  fHourly.input.addEventListener("input", update);
  curSelect.addEventListener("change", update);
  renderRows(-1);
  update();
})(typeof window !== "undefined" ? window : globalThis);
