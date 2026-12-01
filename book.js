// /en/book/ and /he/book/ (src/app/landing/book-page.tsx): free times from Michael's calendar, then the booking.
// Talks only to Michael's own Apps Script web app (apps-script/lead-booking.gs). No cookies, no other services.
// Country codes whose numbers are written at home with a trunk 0 (UK 07700..., Israel 054...). Visitors often keep
// that 0 after the country code ("+972 054-698-0558", "+44 07700 900123"); in international format it must go.
// Country codes are prefix-free, so a match at the start is the real code. Italy (39) is left out on purpose: there
// the 0 is part of the number. Mirrored in apps-script/lead-booking.gs (normalizePhone).
var BOOK_TRUNK0_CC = ["972", "971", "966", "962", "353", "380", "234", "254", "880", "44", "49", "33", "31", "32", "41", "43", "61", "64", "27", "91", "90", "20", "62", "66", "81", "82", "86", "63", "60", "92", "84", "98", "94", "95"];
/** Any typed phone to E.164 (+CC digits); spaces, dashes, brackets and direction marks are dropped. A leading 0 takes the page's default country code; 00 becomes +;
 *  a 0 right after a +CC that uses a trunk 0 is dropped. Returns "" for nothing usable. */
function bookPhone(raw, cc) {
  var p = String(raw || "").replace(/[^\d+]/g, "");
  if (!p) return "";
  if (p.indexOf("00") === 0) p = "+" + p.slice(2);
  else if (p.charAt(0) === "0") p = "+" + cc + p.slice(1);
  if (p.charAt(0) === "+") {
    var codes = BOOK_TRUNK0_CC.slice().sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < codes.length; i++) {
      var c = codes[i];
      if (p.indexOf("+" + c) === 0) {
        if (p.charAt(c.length + 1) === "0") p = "+" + c + p.slice(c.length + 2).replace(/^0+/, "");
        break;
      }
    }
  }
  return p;
}
/** Free-times request with a time limit: a slow or broken feed must never leave the page on "Loading...". */
function bookFetchSlots(url, ms, fetchFn) {
  var f = fetchFn || fetch;
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
  var timeout = new Promise(function (_, reject) { setTimeout(function () { reject(new Error("timeout")); }, ms + 50); });
  return Promise.race([f(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { return r.json(); }), timeout])
    .then(function (j) { return j && j.ok && Array.isArray(j.slots) ? j.slots : []; }, function () { return []; })
    .then(function (slots) { clearTimeout(timer); return slots; });
}
(() => {
  if (typeof document === "undefined") return;
  const form = document.getElementById("bk-form");
  if (!form) return;
  const endpoint = form.dataset.endpoint;
  const lang = form.dataset.lang === "he" ? "he" : "en";
  const t = JSON.parse(form.dataset.i18n || "{}");
  const list = document.getElementById("bk-slot-list");
  const err = document.getElementById("bk-error");
  const done = document.getElementById("bk-done");
  const btn = form.querySelector("button[type=submit]");
  const locale = lang === "he" ? "he-IL" : "en-GB";

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Times are shown in the visitor's own time zone; the Israel and UK equivalents are shown once a time is picked.
  const localTz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || "UTC";
  const hm = (d, tz) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(d);
  const tzNote = document.getElementById("bk-tz");
  if (tzNote && t.slotsTz) tzNote.textContent = t.slotsTz.replace("{tz}", localTz.replace(/_/g, " "));
  const tzLine = document.getElementById("bk-tzline");
  function showTz() {
    const p = form.querySelector("input[name=slot]:checked");
    if (!tzLine) return;
    tzLine.textContent = p ? (t.tzPick || "").replace("{il}", hm(new Date(p.value), "Asia/Jerusalem")).replace("{uk}", hm(new Date(p.value), "Europe/London")) : "";
  }
  form.addEventListener("change", (e) => { if (e.target && e.target.name === "slot") showTz(); });

  // No free times (feed slow, broken or empty): say so, and give the two direct ways to reach Michael.
  // The form below still sends without a time.
  function noSlots() {
    list.textContent = "";
    const p = el("p", "bk-noslots", t.noSlots + " ");
    const links = [];
    if (form.dataset.email) links.push([form.dataset.email, lang === "he" ? "מייל" : "Email Michael"]);
    if (form.dataset.wa) links.push([form.dataset.wa, lang === "he" ? "וואטסאפ" : "WhatsApp"]);
    links.forEach(([href, label], k) => {
      if (k) p.append(" · ");
      const a = el("a", "underline", label); a.href = href;
      if (/^https?:/.test(href)) { a.target = "_blank"; a.rel = "noopener"; }
      p.append(a);
    });
    list.append(p);
  }

  function render(slots) {
    const tz = localTz;
    list.textContent = "";
    list.classList.remove("bk-loading");
    list.removeAttribute("aria-busy");
    if (!slots.length) { noSlots(); return; }
    const dayFmt = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: tz });
    const timeFmt = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
    const days = new Map();
    for (const s of slots) {
      const d = new Date(s.start);
      const key = dayFmt.format(d);
      if (!days.has(key)) days.set(key, []);
      days.get(key).push({ iso: s.start, time: timeFmt.format(d), label: key + ", " + timeFmt.format(d) });
    }
    // One row of day buttons (Today / Tomorrow / Wed 2 Dec, up to MAX_TABS days); a click shows only that day's times.
    // The first day with free times opens by default. Picked times stay picked when switching days.
    const MAX_TABS = 7;
    const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    const shortFmt = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: tz });
    const today = ymdFmt.format(new Date()), tomorrow = ymdFmt.format(new Date(Date.now() + 86400e3));
    const tabs = el("div", "bk-tabs"); tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", lang === "he" ? "בחירת יום" : "Pick a day");
    const groups = [], buttons = [];
    let i = 0;
    for (const [day, times] of days) {
      if (i >= MAX_TABS) break;
      const first = new Date(times[0].iso), ymd = ymdFmt.format(first);
      const name = ymd === today ? (lang === "he" ? "היום" : "Today") : ymd === tomorrow ? (lang === "he" ? "מחר" : "Tomorrow") : shortFmt.format(first);
      const b = el("button", "bk-tab", name); b.type = "button"; b.id = "bk-t" + i;
      b.setAttribute("role", "tab"); b.setAttribute("aria-controls", "bk-d" + i); b.title = day;
      const g = el("div", "bk-day"); g.id = "bk-d" + i;
      g.setAttribute("role", "tabpanel"); g.setAttribute("aria-labelledby", b.id);
      const h = el("h3", null, day);
      const row = el("div", "bk-times"); row.setAttribute("role", "radiogroup"); row.setAttribute("aria-label", day);
      for (const s of times) {
        const lab = el("label");
        const r = el("input"); r.type = "radio"; r.name = "slot"; r.value = s.iso; r.dataset.label = s.label;
        lab.append(r, document.createTextNode(s.time));
        row.append(lab);
      }
      g.append(h, row);
      groups.push(g); buttons.push(b); tabs.append(b);
      i++;
    }
    const show = (n) => buttons.forEach((b, k) => {
      const on = k === n;
      b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
      groups[k].hidden = !on;
    });
    buttons.forEach((b, k) => {
      b.addEventListener("click", () => show(k));
      b.addEventListener("keydown", (e) => {
        const next = { ArrowRight: lang === "he" ? -1 : 1, ArrowLeft: lang === "he" ? 1 : -1 }[e.key];
        if (!next) return;
        e.preventDefault();
        const n = (k + next + buttons.length) % buttons.length;
        show(n); buttons[n].focus();
      });
    });
    list.append(tabs, ...groups);
    show(0);
  }

  if (endpoint) {
    list.classList.add("bk-loading");
    list.setAttribute("aria-busy", "true");
    bookFetchSlots(endpoint + "?slots=1&lang=" + lang, 12000).then(render);
  } else render([]);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const v = (n) => ((form.elements[n] && form.elements[n].value) || "").trim();
    // Phone: international format. A leading 0 takes the page's default country code (+44 on /en/, +972 on /he/).
    const ph = form.elements.phone;
    const cc = (ph && ph.dataset.cc) || (lang === "he" ? "972" : "44");
    const phone = ph ? bookPhone(ph.value, cc) : "";
    // No leading 0 and no "+": the country code is missing, so ask for it instead of guessing (Codex 30/11).
    if (ph) {
      ph.setCustomValidity(/^\+[1-9]\d{7,14}$/.test(phone) ? "" : (ph.dataset.bad || "Invalid phone"));
      if (!ph.checkValidity()) { ph.reportValidity(); ph.focus(); return; }
      ph.setCustomValidity("");
    }
    if (form.elements.email && !form.elements.email.checkValidity()) { form.elements.email.reportValidity(); form.elements.email.focus(); return; }
    const picked = form.querySelector("input[name=slot]:checked");
    const payload = {
      name: v("name") || v("email").split("@")[0], email: v("email"), phone, business: "", pain: "",
      prefs: picked ? picked.dataset.label : "", slot: picked ? picked.value : "", tz: localTz,
      page: location.pathname, lang, website: v("website"),
    };
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = t.sending;
    let res = null;
    try {
      // text/plain: no CORS preflight; the script reads the JSON body itself.
      const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) });
      res = await r.json().catch(() => null);
    } catch {}
    btn.disabled = false;
    btn.textContent = label;
    if (!res || res.ok !== true) {
      err.textContent = t.fail + " ";
      const a = el("a", "underline", lang === "he" ? "וואטסאפ" : form.dataset.fallback.replace(/^mailto:/, ""));
      a.href = form.dataset.fallback;
      err.append(a);
      return;
    }
    if (window.formSubmitted) window.formSubmitted(form);
    for (const fs of form.querySelectorAll("fieldset")) fs.hidden = true;
    done.hidden = false;
    done.textContent = res.booked ? t.okBooked.replace("{when}", picked ? picked.dataset.label : res.booked) : t.okNoSlot;
    done.setAttribute("tabindex", "-1");
    done.focus();
  });
})();
