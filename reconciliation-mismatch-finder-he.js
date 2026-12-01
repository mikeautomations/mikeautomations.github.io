// /he/reconciliation-mismatch-finder/ client logic. Needs public/he-tools-core.js first. Progressive enhancement: the page explains the
// matching and shows a worked example without JS. No dependencies, no network requests, no cookies, no storage: nothing pasted here
// leaves the device. PART 1 is a copy of the logic in src/app/landing/data/tools/mismatch-finder.ts with the types removed;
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

  root.HeMismatchFinder = { MAX_LINES, parseAmount, parseLines, findMismatches, fmtCents, fmtPlain, csvCell, toCsv, csvRows };

  // ---------- PART 2: the page ----------
  if (typeof document === "undefined") return;
  const T = root.HeTools;
  const app = document.getElementById("hmmf-app");
  const dataEl = document.getElementById("hmmf-data");
  if (!T || !app || !dataEl) return;
  let DATA;
  try { DATA = JSON.parse(dataEl.textContent || ""); } catch (e) { return; }
  const { el, button, field } = T;
  const CAP = DATA.cap || 500;

  const L = {
    line: "שורה", ref: "אסמכתה", amount: "סכום", refA: "אסמכתה (רשימה א)", amountA: "סכום (רשימה א)", refB: "אסמכתה (רשימה ב)",
    amountB: "סכום (רשימה ב)", diff: "הפרש (א פחות ב)", lineA: "שורה ברשימה א", lineB: "שורה ברשימה ב",
  };

  function checkbox(label, checked, id) {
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
  function textArea(rows) {
    const t = T.textArea(rows);
    t.spellcheck = false;
    t.setAttribute("autocomplete", "off");
    t.setAttribute("wrap", "off");
    t.setAttribute("dir", "auto");
    return t;
  }

  app.textContent = "";

  // Lists
  const boxLists = el("section", "ht-box mmf-noprint");
  boxLists.setAttribute("aria-labelledby", "hmmf-h-lists");
  const hLists = el("h2", "lx-h3", "שתי הרשימות שלכם");
  hLists.id = "hmmf-h-lists";
  const listHint = el("p", "ht-hint", "פריט אחד בכל שורה: אסמכתה וסכום, מופרדים בפסיק, בטאב או בנקודה-פסיק. אפשר להדביק שתי עמודות מגיליון. אם בשורה יש יותר משתי עמודות, הראשונה היא האסמכתה והאחרונה היא הסכום.");
  const fA = field("רשימה א (למשל דף החשבון בבנק)", textArea(10));
  const fB = field("רשימה ב (למשל ספר החשבונות)", textArea(10));
  const gLists = el("div", "ht-grid mmf-lists");
  gLists.append(fA.wrap, fB.wrap);
  boxLists.append(hLists, listHint, gLists);

  // Options
  const boxOpts = el("section", "ht-box mmf-noprint");
  boxOpts.setAttribute("aria-labelledby", "hmmf-h-opts");
  const hOpts = el("h2", "lx-h3", "איך להתאים");
  hOpts.id = "hmmf-h-opts";
  const fMode = field("התאמה לפי", T.select([
    { value: "both", label: "אסמכתה וסכום" },
    { value: "ref", label: "אסמכתה בלבד (ואז מוצגים הפרשי סכום)" },
    { value: "amount", label: "סכום בלבד (לרשימות בלי אסמכתאות)" },
  ]), "בהתאמה לפי סכום בלבד, ערך אחד בשורה נקרא כסכום. בשאר המצבים, ערך אחד בשורה נקרא כאסמכתה.");
  const fFormat = field("פורמט מספרים", T.select([{ value: "us", label: "1,234.56" }, { value: "eu", label: "1.234,56" }]), "חל על שתי הרשימות.");
  const fTol = field("סטייה מותרת בסכום", T.textInput("text", "0", { autocomplete: "off", inputMode: "decimal" }), "לא חובה. סכומים שקרובים עד כדי כך נחשבים מתאימים, למשל 0.05. לא פועל בהתאמה לפי סכום בלבד.");
  const gOpts = el("div", "ht-grid");
  gOpts.append(fMode.wrap, fFormat.wrap, fTol.wrap);
  const cHeader = checkbox("השורה הראשונה היא כותרת", false, "hmmf-c-header");
  const cCase = checkbox("להתעלם מאותיות גדולות וקטנות ומרווחים בקצוות האסמכתאות", true, "hmmf-c-case");
  const optHint = el("p", "ht-hint", "שורה ראשונה שהסכום בה אינו מספר מדולגת גם היא, כשורת כותרת.");
  const btnRow = el("div", "try-controls");
  const btnGo = button("השוואת הרשימות", true);
  const btnEx = button("טעינת דוגמה");
  const btnClear = button("ניקוי");
  btnRow.append(btnGo, btnEx, btnClear);
  boxOpts.append(hOpts, gOpts, cHeader.wrap, cCase.wrap, optHint, btnRow);

  // Results
  const boxOut = el("section", "ht-box");
  boxOut.setAttribute("aria-labelledby", "hmmf-h-out");
  const hOut = el("h2", "lx-h3", "מה מתאים ומה לא");
  hOut.id = "hmmf-h-out";
  const status = el("p", "ht-subject", "הדביקו את שתי הרשימות ולחצו על השוואה. שום דבר ממה שתדביקו לא עוזב את המכשיר.");
  status.setAttribute("aria-live", "polite");
  const results = el("div");
  results.style.display = "grid";
  results.style.gap = "0.75rem";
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
    const t = el("table", "ht-when mmf-table");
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
      const b = button("הורדת CSV");
      b.classList.add("mmf-noprint");
      b.setAttribute("aria-label", "הורדת " + title + " כקובץ CSV");
      b.addEventListener("click", () => download(csvKind, fileName));
      top.append(b);
    }
    sec.append(top);
    if (!list.length) {
      sec.append(el("p", "ht-hint", emptyText));
      return sec;
    }
    sec.append(table(head, list.slice(0, CAP).map(mapRow), numCols));
    if (list.length > CAP) sec.append(el("p", "ht-hint", "מוצגות " + CAP + " הראשונות מתוך " + list.length + ". קובץ ה-CSV כולל את כולן."));
    return sec;
  }

  function lineList(nums) {
    const shown = nums.slice(0, 10).join(", ");
    return nums.length > 10 ? shown + " ועוד " + (nums.length - 10) : shown;
  }

  function render(res, pa, pb, tol) {
    results.textContent = "";
    const counts = el("table", "ht-when");
    const tb = el("tbody");
    const row = (th, td) => {
      const tr = el("tr");
      const h = el("th", null, th);
      h.scope = "row";
      tr.append(h, cell("td", td, "mmf-num"));
      tb.append(tr);
    };
    row("מתאימים", String(res.matched.length));
    row("רק ברשימה א", String(res.onlyA.length));
    row("רק ברשימה ב", String(res.onlyB.length));
    if (res.mode === "ref") row("הפרשי סכום", String(res.diffs.length));
    row("סך רשימה א", fmtCents(res.totalA));
    row("סך רשימה ב", fmtCents(res.totalB));
    row("סך רשימה א פחות סך רשימה ב", fmtCents(res.difference));
    row("סך הפריטים שרק ברשימה א", fmtCents(res.totalOnlyA));
    row("סך הפריטים שרק ברשימה ב", fmtCents(res.totalOnlyB));
    counts.append(tb);
    results.append(counts);

    const notes = [];
    for (const [name, p] of [["א", pa], ["ב", pb]]) {
      if (p.headerSkipped) notes.push("רשימה " + name + ": השורה הראשונה נקראה ככותרת ודולגה (" + p.headerSkipped + ").");
      if (p.invalid.length) notes.push("רשימה " + name + ": " + (p.invalid.length === 1 ? "שורה אחת הושמטה" : p.invalid.length + " שורות הושמטו") + " כי הסכום אינו מספר (שורה " + lineList(p.invalid.map((x) => x.line)) + "). בדקו את הגדרת פורמט המספרים.");
    }
    if (tol > 0 && res.mode !== "amount") notes.push("סכומים שההפרש ביניהם עד " + fmtCents(tol) + " נספרו כמתאימים.");
    for (const n of notes) results.append(el("p", "ht-hint", n));

    const head = res.mode === "amount" ? ["שורה ב-א", "אסמכתה ב-א", "סכום", "שורה ב-ב", "אסמכתה ב-ב"] : ["שורה ב-א", "אסמכתה ב-א", "סכום ב-א", "שורה ב-ב", "אסמכתה ב-ב", "סכום ב-ב"];
    const matchedRow = (p) => (res.mode === "amount"
      ? [String(p.a.line), p.a.ref, amt(p.a.cents), String(p.b.line), p.b.ref]
      : [String(p.a.line), p.a.ref, amt(p.a.cents), String(p.b.line), p.b.ref, amt(p.b.cents)]);
    const matchedNum = res.mode === "amount" ? [0, 2, 3] : [0, 2, 3, 5];
    const onlyHead = ["שורה", "אסמכתה", "סכום"];
    const onlyRow = (r) => [String(r.line), r.ref, amt(r.cents)];
    results.append(
      section("hmmf-s-a", "רק ברשימה א", res.onlyA, "onlyA", "only-in-list-a.csv", onlyHead, onlyRow, [0, 2], "אין. כל שורה ברשימה א הותאמה."),
      section("hmmf-s-b", "רק ברשימה ב", res.onlyB, "onlyB", "only-in-list-b.csv", onlyHead, onlyRow, [0, 2], "אין. כל שורה ברשימה ב הותאמה.")
    );
    if (res.mode === "ref") {
      results.append(section("hmmf-s-d", "הפרשי סכום", res.diffs, "diffs", "amount-differences.csv", ["אסמכתה", "סכום ב-א", "סכום ב-ב", "הפרש (א פחות ב)", "שורה ב-א", "שורה ב-ב"], (p) => [p.a.ref, amt(p.a.cents), amt(p.b.cents), fmtCents(p.diff), String(p.a.line), String(p.b.line)], [1, 2, 3, 4, 5], "אין. בכל שורה עם אותה אסמכתה הסכום זהה."));
    }
    results.append(section("hmmf-s-m", "מתאימים", res.matched, "matched", "matched.csv", head, matchedRow, matchedNum, "שום דבר לא הותאם."));
    results.append(el("p", "ht-hint", "זה מראה איפה שתי הרשימות שונות, לא למה. פריטים יכולים להיות שונים מסיבות רגילות, למשל תאריכים שונים, ולכן כל אחד צריך מבט של אדם."));
    const pr = button("הדפסה או שמירה כ-PDF");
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
      status.textContent = "בכל רשימה אפשר עד " + group3(MAX_LINES) + " שורות. פצלו את הרשימה הארוכה לחלקים והשוו כל חלק בנפרד.";
      return;
    }
    if (!pa.rows.length && !pb.rows.length) {
      status.textContent = "הדביקו משהו בשתי הרשימות ואז לחצו על השוואה.";
      return;
    }
    let tol = 0;
    const tolText = fTol.input.value.trim();
    if (tolText && mode !== "amount") {
      const t = parseAmount(tolText, format);
      if (t === null) { status.textContent = "הסטייה המותרת אינה מספר. השאירו 0 להתאמה מדויקת."; return; }
      tol = Math.abs(t);
    }
    const res = findMismatches(pa.rows, pb.rows, { mode, ignoreCase: cCase.input.checked, tolerance: tol });
    last = { res };
    status.textContent = "הושוו " + pa.rows.length + " שורות ברשימה א מול " + pb.rows.length + " ברשימה ב: " + res.matched.length + " מתאימות, " + res.onlyA.length + " רק ברשימה א, " + res.onlyB.length + " רק ברשימה ב" + (mode === "ref" ? ", " + res.diffs.length + " עם סכום שונה" : "") + ".";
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
    status.textContent = "נוקה. הדביקו שתי רשימות ולחצו על השוואה.";
    fA.input.focus();
  });
})(typeof window !== "undefined" ? window : globalThis);
