// /en/book/ and /he/book/ (src/app/landing/book-page.tsx): free times from Michael's calendar, then the booking.
// Talks only to Michael's own Apps Script web app (apps-script/lead-booking.gs). No cookies, no other services.
(() => {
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

  function render(slots) {
    const tz = localTz;
    list.textContent = "";
    if (!slots.length) { list.textContent = t.noSlots; return; }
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
    fetch(endpoint + "?slots=1&lang=" + lang)
      .then((r) => r.json())
      .then((j) => { if (j && j.ok && Array.isArray(j.slots)) render(j.slots); else render([]); })
      .catch(() => render([]));
  } else render([]);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const v = (n) => ((form.elements[n] && form.elements[n].value) || "").trim();
    // Phone: international format. A leading 0 takes the page's default country code (+44 on /en/, +972 on /he/).
    const ph = form.elements.phone;
    const cc = (ph && ph.dataset.cc) || (lang === "he" ? "972" : "44");
    let phone = ph ? ph.value.replace(/[\s().-]/g, "") : "";
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    else if (phone.startsWith("0")) phone = "+" + cc + phone.slice(1);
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
