// /en/reconciliation-mismatch-finder/ client logic. Progressive enhancement: the page explains the matching and shows a worked example without JS.
// No dependencies, no network requests, no cookies, no storage: nothing pasted here leaves the device.
// PART 1 is a copy of the logic in src/app/landing/data/tools/mismatch-finder.ts with the types removed;
// tests/mismatch-finder.test.ts loads this file in a sandbox and checks both copies agree.
// It shows differences only. It never says why two items differ.
(function (root) {
  "use strict";

  // ---------- PART 1: pure logic (keep identical to mismatch-finder.ts) ----------
  const MAX_LINES = 20000;

  // Reads an amount as people paste it. Returns whole minor units (cents), or null when it is not a number.
  // format "us": 1,234.56   format "eu": 1.234,56. Currency symbols and spaces are ignored; a minus sign or brackets mean negative.
  function parseAmount(text, format) {
    let s = String(text == null ? "" : text);
    s = s.replace(/[\u2212\u2012-\u2015]/g, "-");
    s = s.replace(/[\s\u200e\u200f$\u00a3\u20ac\u20aa\u00a5]/g, "");
    s = s.replace(/(USD|GBP|EUR|ILS|NIS)/gi, "");
    if (!s) return null;
    let neg = false;
    if (s.length > 1 && s.charAt(0) === "(" && s.charAt(s.length - 1) === ")") { neg = true; s = s.slice(1, -1); }
    if (s.charAt(0) === "-") { neg = true; s = s.slice(1); }
    else if (s.charAt(0) === "+") s = s.slice(1);
    else if (s.length > 1 && s.charAt(s.length - 1) === "-") { neg = true; s = s.slice(0, -1); }
    if (!/^[\d.,]+$/.test(s)) return null;
    const eu = format === "eu";
    const dec = eu ? "," : ".";
    const th = eu ? "." : ",";
    const parts = s.split(dec);
    if (parts.length > 2) return null;
    const intPart = parts[0];
    const frac = parts.length === 2 ? parts[1] : "";
    if (frac && !/^\d+$/.test(frac)) return null;
    const grouped = th === "," ? /^(\d{1,3}(,\d{3})+|\d*)$/ : /^(\d{1,3}(\.\d{3})+|\d*)$/;
    if (!grouped.test(intPart)) return null;
    const digits = intPart.split(th).join("");
    if (!digits && !frac) return null;
    if (digits.length > 13) return null;
    const f = frac + "00";
    let c = Number(digits || "0") * 100 + Number(f.slice(0, 2));
    if (f.length > 2 && f.charCodeAt(2) >= 53) c += 1;
    return c === 0 ? 0 : neg ? -c : c;
  }

  function unquote(s) {
    const t = s.trim();
    return t.length >= 2 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"' ? t.slice(1, -1).replace(/""/g, '"') : s;
  }

  // One line into cells: tab, else semicolon, else the first comma. More than two cells: first and last are used.
  function splitLine(line, mode, format) {
    let cells;
    if (line.indexOf("\t") >= 0) cells = line.split("\t");
    else if (line.indexOf(";") >= 0) cells = line.split(";");
    else if (mode === "amount" && parseAmount(line, format) !== null) return [line];
    else {
      const q = /^\s*("(?:[^"]|"")*")\s*,([\s\S]*)$/.exec(line);
      const k = line.indexOf(",");
      cells = q ? [q[1], q[2]] : k < 0 ? [line] : [line.slice(0, k), line.slice(k + 1)];
    }
    if (cells.length > 2) cells = [cells[0], cells[cells.length - 1]];
    return cells.map(unquote);
  }

  // text -> { rows: [{ line, ref, cents }], invalid: [{ line, text }], headerSkipped, tooMany, lines }
  // mode "both" (reference, amount), "ref" (reference only: amount optional), "amount" (amount only: a single value is an amount).
  function parseLines(text, opts) {
    const o = opts || {};
    const mode = o.mode || "both";
    const format = o.format === "eu" ? "eu" : "us";
    const raw = String(text == null ? "" : text).replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
    const rows = [];
    const invalid = [];
    let seen = 0;
    let headerSkipped = "";
    for (let i = 0; i < raw.length; i++) {
      const line = raw[i];
      if (!line.trim()) continue;
      seen++;
      if (seen > MAX_LINES) return { rows: [], invalid: [], headerSkipped: "", tooMany: true, lines: seen };
      const cells = splitLine(line, mode, format);
      let ref = "";
      let amtText = null;
      if (cells.length === 1) {
        if (mode === "amount") amtText = cells[0];
        else ref = cells[0];
      } else {
        ref = cells[0];
        amtText = cells[1];
      }
      const filled = amtText != null && amtText.trim() !== "";
      const cents = filled ? parseAmount(amtText, format) : null;
      const bad = mode === "amount" ? cents === null : filled && cents === null;
      if (seen === 1 && (o.header || (bad && (mode === "amount" || cells.length > 1)))) {
        headerSkipped = line.trim().slice(0, 80);
        continue;
      }
      if (bad) { invalid.push({ line: i + 1, text: line.trim().slice(0, 80) }); continue; }
      rows.push({ line: i + 1, ref, cents });
    }
    return { rows, invalid, headerSkipped, tooMany: false, lines: seen };
  }

  const normRef = (ref, ignoreCase) => (ignoreCase ? String(ref).trim().toLowerCase() : String(ref));

  // One-to-one matching with Maps. Duplicates are matched in pairs, in the order they appear; extras stay unmatched.
  // mode "both": same reference and amount (within the tolerance, in cents). mode "ref": same reference, then the amounts are
  // compared. mode "amount": same amount. Result: matched, diffs (mode "ref" only), onlyA, onlyB, totals in cents.
  function findMismatches(a, b, opts) {
    const o = opts || {};
    const mode = o.mode === "ref" || o.mode === "amount" ? o.mode : "both";
    const tol = Math.max(0, Math.round(Number(o.tolerance) || 0));
    const ic = o.ignoreCase !== false;
    const refKey = (r) => (mode === "amount" ? "" : normRef(r.ref, ic));
    const amtKey = (r) => (r.cents == null ? "" : String(r.cents));
    const exactKey = (r) => (mode === "amount" ? amtKey(r) : refKey(r) + "\u0000" + amtKey(r));
    const aUsed = new Uint8Array(a.length);
    const bPartner = new Int32Array(b.length).fill(-1);

    // Pass 1: same reference and the same amount (or the same amount alone).
    const exact = new Map();
    for (let i = 0; i < a.length; i++) {
      const k = exactKey(a[i]);
      const q = exact.get(k);
      if (q) q.list.push(i); else exact.set(k, { list: [i], head: 0 });
    }
    for (let j = 0; j < b.length; j++) {
      const q = exact.get(exactKey(b[j]));
      if (q && q.head < q.list.length) {
        const i = q.list[q.head++];
        aUsed[i] = 1;
        bPartner[j] = i;
      }
    }

    // Pass 2: what is left. By reference, the amount may differ. By reference and amount, it may differ within the tolerance.
    if (mode === "ref" || (mode === "both" && tol > 0)) {
      const byRef = new Map();
      for (let i = 0; i < a.length; i++) {
        if (aUsed[i]) continue;
        const k = refKey(a[i]);
        const q = byRef.get(k);
        if (q) q.push(i); else byRef.set(k, [i]);
      }
      for (let j = 0; j < b.length; j++) {
        if (bPartner[j] >= 0) continue;
        const q = byRef.get(refKey(b[j]));
        if (!q || !q.length) continue;
        let pick = -1;
        if (mode === "ref") pick = 0;
        else if (b[j].cents != null) {
          let best = Infinity;
          for (let n = 0; n < q.length; n++) {
            const ac = a[q[n]].cents;
            if (ac == null) continue;
            const d = Math.abs(ac - b[j].cents);
            if (d <= tol && d < best) { best = d; pick = n; }
          }
        }
        if (pick < 0) continue;
        const i = q.splice(pick, 1)[0];
        aUsed[i] = 1;
        bPartner[j] = i;
      }
    }

    const pairs = [];
    for (let j = 0; j < b.length; j++) {
      if (bPartner[j] < 0) continue;
      const ra = a[bPartner[j]];
      const rb = b[j];
      pairs.push({ a: ra, b: rb, diff: ra.cents == null || rb.cents == null ? null : ra.cents - rb.cents });
    }
    pairs.sort((x, y) => x.a.line - y.a.line);
    const matched = [];
    const diffs = [];
    for (const p of pairs) {
      if (mode === "ref" && p.diff !== null && Math.abs(p.diff) > tol) diffs.push(p);
      else matched.push(p);
    }
    const onlyA = [];
    for (let i = 0; i < a.length; i++) if (!aUsed[i]) onlyA.push(a[i]);
    const onlyB = [];
    for (let j = 0; j < b.length; j++) if (bPartner[j] < 0) onlyB.push(b[j]);
    const sum = (list) => list.reduce((t, r) => t + (r.cents == null ? 0 : r.cents), 0);
    const totalA = sum(a);
    const totalB = sum(b);
    return {
      mode,
      matched,
      diffs,
      onlyA,
      onlyB,
      countA: a.length,
      countB: b.length,
      totalA,
      totalB,
      totalOnlyA: sum(onlyA),
      totalOnlyB: sum(onlyB),
      difference: totalA - totalB,
    };
  }

  const group3 = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const pad2 = (n) => String(n % 100).padStart(2, "0");
  /** 123456 -> "1,234.56", -5 -> "-0.05". */
  function fmtCents(c) {
    const abs = Math.abs(c);
    return (c < 0 ? "-" : "") + group3(Math.floor(abs / 100)) + "." + pad2(abs);
  }
  /** 123456 -> "1234.56": the form written into CSV files, so a spreadsheet reads it as a number. */
  function fmtPlain(c) {
    const abs = Math.abs(c);
    return (c < 0 ? "-" : "") + String(Math.floor(abs / 100)) + "." + pad2(abs);
  }

  const csvCell = (v) => {
    const s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  /** BOM first so Excel reads UTF-8, CRLF line ends. */
  function toCsv(rows) {
    return "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }
  const plainAmt = (c) => (c == null ? "" : fmtPlain(c));
  /** Rows for one CSV. kind: "matched" | "diffs" | "onlyA" | "onlyB". L holds the column names (so the logic has no language). */
  function csvRows(kind, res, L) {
    if (kind === "onlyA" || kind === "onlyB") {
      return [[L.line, L.ref, L.amount]].concat(res[kind].map((r) => [r.line, r.ref, plainAmt(r.cents)]));
    }
    if (kind === "diffs") {
      return [[L.refA, L.amountA, L.amountB, L.diff, L.lineA, L.lineB]].concat(
        res.diffs.map((p) => [p.a.ref, plainAmt(p.a.cents), plainAmt(p.b.cents), plainAmt(p.diff), p.a.line, p.b.line])
      );
    }
    return [[L.refA, L.amountA, L.refB, L.amountB, L.lineA, L.lineB]].concat(
      res.matched.map((p) => [p.a.ref, plainAmt(p.a.cents), p.b.ref, plainAmt(p.b.cents), p.a.line, p.b.line])
    );
  }
  // ---------- end PART 1 ----------

  root.MismatchFinder = { MAX_LINES, parseAmount, parseLines, findMismatches, fmtCents, fmtPlain, csvCell, toCsv, csvRows };

  // ---------- PART 2: the page ----------
  if (typeof document === "undefined") return;
  const app = document.getElementById("mmf-app");
  const dataEl = document.getElementById("mmf-data");
  if (!app || !dataEl) return;
  let DATA;
  try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const CAP = DATA.cap || 500;

  const L = {
    line: "Line", ref: "Reference", amount: "Amount", refA: "Reference (list A)", amountA: "Amount (list A)", refB: "Reference (list B)",
    amountB: "Amount (list B)", diff: "Difference (A minus B)", lineA: "Line in list A", lineB: "Line in list B",
  };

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
    const id = "mmf-f" + ++uid;
    const wrap = el("div", "ft-field");
    const lab = el("label", null, label);
    lab.htmlFor = id;
    input.id = id;
    wrap.append(lab, input);
    if (hint) {
      const h = el("p", "ft-hint", hint);
      h.id = id + "-hint";
      input.setAttribute("aria-describedby", h.id);
      wrap.append(h);
    }
    return { wrap, input };
  }
  function checkbox(label, checked) {
    const id = "mmf-f" + ++uid;
    const wrap = el("div", "mmf-check");
    const input = el("input");
    input.type = "checkbox";
    input.id = id;
    input.checked = !!checked;
    const lab = el("label", null, label);
    lab.htmlFor = id;
    wrap.append(input, lab);
    return { wrap, input };
  }
  function select(options) {
    const s = el("select");
    for (const o of options) {
      const opt = el("option", null, o[1]);
      opt.value = o[0];
      s.append(opt);
    }
    return s;
  }
  function textArea(rows) {
    const t = el("textarea");
    t.rows = rows;
    t.spellcheck = false;
    t.setAttribute("autocomplete", "off");
    t.setAttribute("wrap", "off");
    return t;
  }

  app.textContent = "";

  // Lists
  const boxLists = el("section", "ft-box mmf-noprint");
  boxLists.setAttribute("aria-labelledby", "mmf-h-lists");
  const hLists = el("h2", "lx-h3", "Your two lists");
  hLists.id = "mmf-h-lists";
  const listHint = el("p", "ft-hint", "One item per line: a reference and an amount, separated by a comma, a tab or a semicolon. Pasting two spreadsheet columns works. If a line has more than two columns, the first is the reference and the last is the amount.");
  const fA = field("List A (for example, the bank statement)", textArea(10));
  const fB = field("List B (for example, the ledger)", textArea(10));
  const gLists = el("div", "ft-grid mmf-lists");
  gLists.append(fA.wrap, fB.wrap);
  boxLists.append(hLists, listHint, gLists);

  // Options
  const boxOpts = el("section", "ft-box mmf-noprint");
  boxOpts.setAttribute("aria-labelledby", "mmf-h-opts");
  const hOpts = el("h2", "lx-h3", "How to match");
  hOpts.id = "mmf-h-opts";
  const fMode = field("Match on", select([["both", "Reference and amount"], ["ref", "Reference only (then show amount differences)"], ["amount", "Amount only (lists with no references)"]]), "With amount only, one value on a line is read as an amount. In the other modes, one value on a line is read as a reference.");
  const fFormat = field("Number format", select([["us", "1,234.56"], ["eu", "1.234,56"]]), "Applies to both lists.");
  const fTol = field("Amount tolerance", el("input"), "Optional. Amounts this close count as a match, for example 0.05. Not used when matching on amount only.");
  fTol.input.type = "text";
  fTol.input.setAttribute("inputmode", "decimal");
  fTol.input.setAttribute("autocomplete", "off");
  fTol.input.value = "0";
  const gOpts = el("div", "ft-grid");
  gOpts.append(fMode.wrap, fFormat.wrap, fTol.wrap);
  const cHeader = checkbox("First line is a header", false);
  const cCase = checkbox("Ignore case and surrounding spaces in references", true);
  const optHint = el("p", "ft-hint", "A first line whose amount is not a number is also skipped as a header.");
  const btnRow = el("div", "try-controls");
  const btnGo = button("Compare the lists", true);
  const btnEx = button("Load an example");
  const btnClear = button("Clear");
  btnRow.append(btnGo, btnEx, btnClear);
  boxOpts.append(hOpts, gOpts, cHeader.wrap, cCase.wrap, optHint, btnRow);

  // Results
  const boxOut = el("section", "ft-box");
  boxOut.setAttribute("aria-labelledby", "mmf-h-out");
  const hOut = el("h2", "lx-h3", "What matches and what does not");
  hOut.id = "mmf-h-out";
  const status = el("p", "ft-subject", "Paste your two lists and press Compare. Nothing you paste leaves your device.");
  status.setAttribute("aria-live", "polite");
  const results = el("div", "ft-msg");
  boxOut.append(hOut, status, results);

  app.append(boxLists, boxOpts, boxOut);

  let last = null;

  function download(kind, name) {
    if (!last) return;
    const csv = toCsv(csvRows(kind, last.res, L));
    const a = document.createElement("a");
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    } catch (e) {
      url = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
    }
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    if (url.indexOf("blob:") === 0) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const cell = (tag, text, cls) => el(tag, cls || null, text);
  function table(head, rows, numCols) {
    const wrap = el("div", "mmf-scroll");
    const t = el("table", "ft-when mmf-table");
    const thead = el("thead");
    const hr = el("tr");
    head.forEach((h, i) => {
      const th = el("th", numCols.indexOf(i) >= 0 ? "mmf-num" : null, h);
      th.scope = "col";
      hr.append(th);
    });
    thead.append(hr);
    const tbody = el("tbody");
    for (const r of rows) {
      const tr = el("tr");
      r.forEach((v, i) => tr.append(cell("td", v, numCols.indexOf(i) >= 0 ? "mmf-num" : "mmf-text")));
      tbody.append(tr);
    }
    t.append(thead, tbody);
    wrap.append(t);
    return wrap;
  }
  const amt = (c) => (c == null ? "" : fmtCents(c));

  function section(id, title, list, csvKind, fileName, head, mapRow, numCols, emptyText) {
    const sec = el("section", "mmf-sec");
    sec.setAttribute("aria-labelledby", id);
    const top = el("div", "mmf-sec-top");
    const h = el("h3", "lx-h3", title + " (" + list.length + ")");
    h.id = id;
    top.append(h);
    if (list.length) {
      const b = button("Download CSV");
      b.classList.add("mmf-noprint");
      b.setAttribute("aria-label", "Download " + title.toLowerCase() + " as CSV");
      b.addEventListener("click", () => download(csvKind, fileName));
      top.append(b);
    }
    sec.append(top);
    if (!list.length) {
      sec.append(el("p", "ft-hint", emptyText));
      return sec;
    }
    sec.append(table(head, list.slice(0, CAP).map(mapRow), numCols));
    if (list.length > CAP) sec.append(el("p", "ft-hint", "Showing the first " + CAP + " of " + list.length + ". The CSV has all of them."));
    return sec;
  }

  function lineList(nums) {
    const shown = nums.slice(0, 10).join(", ");
    return nums.length > 10 ? shown + " and " + (nums.length - 10) + " more" : shown;
  }

  function render(res, pa, pb, tol) {
    results.textContent = "";
    const counts = el("table", "ft-when");
    const tb = el("tbody");
    const row = (th, td) => {
      const tr = el("tr");
      const h = el("th", null, th);
      h.scope = "row";
      tr.append(h, cell("td", td, "mmf-num"));
      tb.append(tr);
    };
    row("Matched", String(res.matched.length));
    row("Only in list A", String(res.onlyA.length));
    row("Only in list B", String(res.onlyB.length));
    if (res.mode === "ref") row("Amount differences", String(res.diffs.length));
    row("List A total", fmtCents(res.totalA));
    row("List B total", fmtCents(res.totalB));
    row("List A total minus list B total", fmtCents(res.difference));
    row("Total of items only in list A", fmtCents(res.totalOnlyA));
    row("Total of items only in list B", fmtCents(res.totalOnlyB));
    counts.append(tb);
    results.append(counts);

    const notes = [];
    for (const [name, p] of [["A", pa], ["B", pb]]) {
      if (p.headerSkipped) notes.push("List " + name + ": the first line was read as a header and skipped (" + p.headerSkipped + ").");
      if (p.invalid.length) notes.push("List " + name + ": " + p.invalid.length + (p.invalid.length === 1 ? " line was" : " lines were") + " left out because the amount is not a number (line " + lineList(p.invalid.map((x) => x.line)) + "). Check the number format setting.");
    }
    if (tol > 0 && res.mode !== "amount") notes.push("Amounts within " + fmtCents(tol) + " of each other were counted as a match.");
    for (const n of notes) results.append(el("p", "ft-hint", n));

    const head = res.mode === "amount" ? ["Line in A", "Reference in A", "Amount", "Line in B", "Reference in B"] : ["Line in A", "Reference in A", "Amount in A", "Line in B", "Reference in B", "Amount in B"];
    const matchedRow = (p) => (res.mode === "amount"
      ? [String(p.a.line), p.a.ref, amt(p.a.cents), String(p.b.line), p.b.ref]
      : [String(p.a.line), p.a.ref, amt(p.a.cents), String(p.b.line), p.b.ref, amt(p.b.cents)]);
    const matchedNum = res.mode === "amount" ? [0, 2, 3] : [0, 2, 3, 5];
    const onlyHead = ["Line", "Reference", "Amount"];
    const onlyRow = (r) => [String(r.line), r.ref, amt(r.cents)];
    results.append(
      section("mmf-s-a", "Only in list A", res.onlyA, "onlyA", "only-in-list-a.csv", onlyHead, onlyRow, [0, 2], "Nothing. Every line in list A was matched."),
      section("mmf-s-b", "Only in list B", res.onlyB, "onlyB", "only-in-list-b.csv", onlyHead, onlyRow, [0, 2], "Nothing. Every line in list B was matched.")
    );
    if (res.mode === "ref") {
      results.append(section("mmf-s-d", "Amount differences", res.diffs, "diffs", "amount-differences.csv", ["Reference", "Amount in A", "Amount in B", "Difference (A minus B)", "Line in A", "Line in B"], (p) => [p.a.ref, amt(p.a.cents), amt(p.b.cents), fmtCents(p.diff), String(p.a.line), String(p.b.line)], [1, 2, 3, 4, 5], "None. Every line with the same reference has the same amount."));
    }
    results.append(section("mmf-s-m", "Matched", res.matched, "matched", "matched.csv", head, matchedRow, matchedNum, "Nothing matched."));
    results.append(el("p", "ft-hint", "This shows where the two lists differ. It does not say why. Items can differ for ordinary reasons, such as different dates, so each one needs a person to look at it."));
    const pr = button("Print or save as PDF");
    pr.classList.add("mmf-noprint");
    pr.addEventListener("click", () => { window.print(); });
    results.append(pr);
  }

  function compare() {
    const mode = fMode.input.value;
    const format = fFormat.input.value;
    const pa = parseLines(fA.input.value, { mode, format, header: cHeader.input.checked });
    const pb = parseLines(fB.input.value, { mode, format, header: cHeader.input.checked });
    last = null;
    results.textContent = "";
    if (pa.tooMany || pb.tooMany) {
      status.textContent = "Each list can have up to " + group3(MAX_LINES) + " lines. Split the longer list into parts and compare them one at a time.";
      return;
    }
    if (!pa.rows.length && !pb.rows.length) {
      status.textContent = "Paste something into the two lists first, then press Compare.";
      return;
    }
    let tol = 0;
    const tolText = fTol.input.value.trim();
    if (tolText && mode !== "amount") {
      const t = parseAmount(tolText, format);
      if (t === null) { status.textContent = "The tolerance is not a number. Leave it as 0 for exact matching."; return; }
      tol = Math.abs(t);
    }
    const res = findMismatches(pa.rows, pb.rows, { mode, ignoreCase: cCase.input.checked, tolerance: tol });
    last = { res };
    status.textContent = "Compared " + pa.rows.length + " lines in list A with " + pb.rows.length + " in list B: " + res.matched.length + " matched, " + res.onlyA.length + " only in list A, " + res.onlyB.length + " only in list B" + (mode === "ref" ? ", " + res.diffs.length + " with a different amount" : "") + ".";
    render(res, pa, pb, tol);
  }

  btnGo.addEventListener("click", compare);
  btnEx.addEventListener("click", () => {
    fA.input.value = DATA.exampleA || "";
    fB.input.value = DATA.exampleB || "";
    fMode.input.value = "both";
    fFormat.input.value = "us";
    fTol.input.value = "0";
    cHeader.input.checked = false;
    cCase.input.checked = true;
    compare();
  });
  btnClear.addEventListener("click", () => {
    fA.input.value = "";
    fB.input.value = "";
    last = null;
    results.textContent = "";
    status.textContent = "Cleared. Paste your two lists and press Compare.";
    fA.input.focus();
  });
})(typeof window !== "undefined" ? window : globalThis);
