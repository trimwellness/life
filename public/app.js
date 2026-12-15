// Life — Jeff's master app: To-Do (#todo), Money (#money), Tracking (#pkgs), Passwords (#keys), Documents (#docs).
(() => {
  const $app = document.getElementById("app");
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} },
  };
  let token = store.get("life.token");
  let D = { pkgs: [], work: [], wsec: [], status: {} };
  let money = null;
  const ui = { open: {}, pkgShowOld: false, moneyEdit: false };
  // Money: accounts Jeff chose to hide (kept on this device). Hidden accounts drop out of totals and transactions.
  let hiddenAccts = new Set((() => { try { return JSON.parse(store.get("life.hiddenAccts") || "[]"); } catch (_) { return []; } })());
  const saveHidden = () => store.set("life.hiddenAccts", hiddenAccts.size ? JSON.stringify([...hiddenAccts]) : null);
  function moneyView() {
    const all = money?.accounts || [], shown = all.filter((a) => !hiddenAccts.has(a.id));
    const sum = (t) => shown.filter((a) => a.type === t).reduce((x, a) => x + (+a.balance || 0), 0);
    const hid = new Set(all.filter((a) => hiddenAccts.has(a.id)).map((a) => a.id));
    return { all, shown, cash: hid.size ? sum("depository") : money?.cash ?? 0, credit: hid.size ? sum("credit") : money?.credit ?? 0,
      transactions: (money?.transactions || []).filter((t) => !t.accountId || !hid.has(t.accountId)) };
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (n, cents = true) => "$" + (+n || 0).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const fmtDay = (k) => new Date(k + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const ago = (t) => { if (!t) return ""; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  async function api(path, opts = {}) {
    const r = await fetch(path.startsWith("/") ? path : "/api/" + path, {
      method: opts.method || "GET",
      headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && d.error === "signin") { token = null; store.set("life.token", null); renderLogin(); throw new Error("signin"); }
    if (!r.ok) throw new Error(d.error || "Something went wrong");
    return d;
  }

  // ---------- Sign in: 4-digit PIN. The device stays signed in after that. ----------
  function renderLogin(err = "") {
    document.querySelector("nav.tabs")?.remove();
    let pin = "";
    $app.innerHTML = `<div class="login"><h1>Life</h1><div class="sub">Enter your PIN</div>
      <div class="pin-dots">${"<i></i>".repeat(4)}</div><div class="err" id="perr">${esc(err)}</div>
      <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map((k) => k === "" ? "<span></span>" : `<button type="button" data-k="${k}">${k}</button>`).join("")}</div></div>`;
    const dots = [...$app.querySelectorAll(".pin-dots i")], perr = document.getElementById("perr");
    const show = () => dots.forEach((d, i) => d.classList.toggle("on", i < pin.length));
    const go = async () => {
      try { const d = await api("login", { method: "POST", body: { pin } }); token = d.token; store.set("life.token", token); boot(); }
      catch (x) { pin = ""; show(); perr.textContent = x.message === "signin" ? "" : x.message; $app.querySelector(".pin-dots").classList.add("shake"); setTimeout(() => $app.querySelector(".pin-dots")?.classList.remove("shake"), 450); }
    };
    const press = (k) => { if (k === "⌫") pin = pin.slice(0, -1); else if (pin.length < 4) pin += k; perr.textContent = ""; show(); if (pin.length === 4) setTimeout(go, 120); };
    $app.querySelector(".pin-pad").onclick = (e) => { const b = e.target.closest("button[data-k]"); if (b) { if (navigator.vibrate) navigator.vibrate(8); press(b.dataset.k); } };
    document.onkeydown = (e) => { if (!document.querySelector(".pin-pad")) return; if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("⌫"); };
  }

  // ---------- Data ----------
  const EMPTY = () => ({ pkgs: [], work: [], wsec: [], status: {} });
  async function boot() {
    if (!token) return renderLogin();
    try { D = { ...EMPTY(), ...(await api("all")) }; } catch (e) { if (e.message !== "signin") $app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    render();
    loadMoney(); pwLoad();
  }
  async function loadMoney() { try { money = await api("money"); } catch (_) { money = { ready: false, why: "Couldn’t load" }; } if (["", "money"].includes(route())) render(); }

  async function save(col, doc) {
    const { id, ...body } = doc;
    const saved = id ? await api(`c/${col}/${id}`, { method: "PUT", body }) : await api(`c/${col}`, { method: "POST", body });
    const list = D[col], i = list.findIndex((x) => x.id === saved.id);
    i >= 0 ? (list[i] = saved) : list.push(saved);
    render();
    return saved;
  }
  async function remove(col, id) {
    await api(`c/${col}/${id}`, { method: "DELETE" });
    D[col] = D[col].filter((x) => x.id !== id);
    render();
  }

  // ---------- Routing ----------
  const route = () => location.hash.replace(/^#/, "").split("?")[0];
  window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
  const TABS = [["", "Home", "home"], ["todo", "To-Do", "check"], ["money", "Money", "wallet"], ["pkgs", "Tracking", "box"], ["more", "More", "grid"]];
  const MORE = ["keys", "docs"];
  const ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="15" r="1.2"/>',
    chart: '<path d="M3 20h18"/><path d="M6 16v-4M11 16V7M16 16v-6M20 5l-5 4-4-3-6 5"/>',
    check: '<path d="M8.5 12.5l2.5 2.5 5-6"/><rect x="3.5" y="3.5" width="17" height="17" rx="4"/>',
    box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    gift: '<rect x="3" y="8" width="18" height="13" rx="1.5"/><path d="M12 8v13M3 12.5h18M12 8C10 4 6 4 6 6.5S12 8 12 8zm0 0c2-4 6-4 6-1.5S12 8 12 8z"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><circle cx="8.5" cy="14" r="1"/><circle cx="12" cy="14" r="1"/>',
    id: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.3 3-2.3s2.4.7 3 2.3M14 10h4M14 13.5h3"/>',
    leaf: '<path d="M12 21v-6M12 15c-4-1-7-4-8-9 4 0 7 2 8 5 1-3 4-5 8-5-1 5-4 8-8 9z"/>',
    car: '<path d="M4 16v-3.5l2-4.5h12l2 4.5V16M3 16h18v3H3zM7 19v1.5M17 19v1.5"/><circle cx="7.5" cy="13.5" r="1"/><circle cx="16.5" cy="13.5" r="1"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.3 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.3-3.5-8.5s1-6 3.5-8.5z"/>',
    plus: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="7" y="8" width="10" height="8" rx="1.5"/><path d="M9.5 11h5M9.5 13.5h3"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
    speaker: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    belloff: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8"/><path d="M10 20.5a2 2 0 0 0 4 0M4 4l16 16"/>',
    face: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9v1.5M15 9v1.5M12 9v4h-1M9.5 15.5c1.4 1.2 3.6 1.2 5 0"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
    shield: '<path d="M12 3l8 3v6c0 4.6-3.4 8.2-8 9-4.6-.8-8-4.4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    photo: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
  const top = (title, right = "") => {
    const isTab = TABS.some(([r]) => r === route());
    const eyebrow = { "To-Do": "Personal & Work", Tracking: "Deliveries", Money: "Portfolio", Passwords: "Encrypted", Documents: "Encrypted" }[title] || "Life";
    return `<div class="top">${isTab ? "" : `<button class="back" data-go="">‹ Home</button>`}<div style="flex:1"></div>${right}</div><h1 data-eyebrow="${eyebrow}">${title}</h1>`;
  };

  function tabBar() {
    let nav = document.querySelector("nav.tabs");
    if (!nav) {
      nav = document.createElement("nav");
      nav.className = "tabs";
      nav.innerHTML = `<div class="in"><span class="ind"></span>${TABS.map(([r, n, ic]) => r === "more" ? `<a href="#" data-act="more" data-tab="more">${svg(ic)}<span>${n}</span></a>` : `<a href="#${r}" data-tab="${r}">${svg(ic)}<span>${n}</span></a>`).join("")}</div>`;
      document.body.appendChild(nav);
    }
    const r = route(), cur = MORE.includes(r) ? "more" : r, i = TABS.findIndex(([x]) => x === cur);
    nav.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.tab === cur));
    const ind = nav.querySelector(".ind");
    ind.style.opacity = i < 0 ? 0 : 1;
    if (i >= 0) ind.style.left = `calc(${i * 20}% + 4px)`;
  }
  // "More": every other section in one sheet.
  function moreSheet() {
    const t = (href, ic, name, sub) => `<a class="more-t" href="#${href}" data-act="close-more">${svg(ic)}<b>${name}</b><small>${sub}</small></a>`;
    sheet(`<div class="more-h">More</div><div class="more-g">
      ${t("keys", "lock", "Passwords", PW.key ? `${PW.vault.items.length} logins` : "Locked")}${t("docs", "id", "Documents", PW.key ? `${(PW.vault.docs || []).length} saved` : "Locked")}
      </div>`);
    document.getElementById("modal")?.classList.add("more-modal");
  }

  let lastRoute = null;
  function render() {
    const r = route();
    const page = { todo: pTodo, pkgs: pPkgs, money: pMoney, keys: pKeys, docs: pDocs }[r] || pHome;
    const fresh = r !== lastRoute;
    lastRoute = r;
    let html;
    try { html = page(); } catch (e) { console.error(e); html = `<div class="card" style="margin-top:80px;border-color:rgba(255,122,107,.5)"><b style="color:#ff9585">This page hit an error</b><div class="sub mono" style="margin-top:8px;word-break:break-word">${esc(String(e && (e.stack || e.message) || e).slice(0, 600))}</div><button class="btn" style="margin-top:12px" onclick="location.hash='';location.reload()">Go Home</button></div>`; }
    $app.innerHTML = `<div class="${fresh ? "enter" : ""}">${html}</div>`;
    tabBar();
    document.body.classList.toggle("on-home", !r);
    if (fresh) countUp();
    else $app.querySelectorAll(".grid.enterTiles").forEach((g) => g.classList.remove("enterTiles"));
    if (!fresh) $app.querySelectorAll("[data-count]").forEach((el) => (el.textContent = fmtCount(el)));
  }

  // Numbers roll up from zero when a page opens.
  const fmtCount = (el, v = +el.dataset.count) => (el.dataset.fmt === "usd" ? usd(v, false) : Math.round(v).toLocaleString("en-US"));
  function countUp() {
    const els = [...$app.querySelectorAll("[data-count]")];
    if (!els.length) return;
    const t0 = performance.now(), dur = 900;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      els.forEach((el) => { if (el.isConnected) el.textContent = fmtCount(el, +el.dataset.count * e); });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- Watch: original green-dial chronograph. Real Eastern time and date; small seconds at 9 sweep at
  // 8 beats a second; tap the watch to start/stop the chronograph, double-tap to reset (30-min counter at 3, 12-hour at 6).
  // Line-drawing watch: thin dark-gold outlines on black, like a technical illustration. Centre (150, 220).
  const WX = 150, WY = 220;
  function watchSVG() {
    const c = WX, cy = WY, P = (a, r) => [c + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)];
    const L = (a, r1, r2, st = "") => { const [x1, y1] = P(a, r1), [x2, y2] = P(a, r2); return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" ${st}/>`; };
    const F = "-apple-system,Helvetica,Arial,sans-serif", G = "#b38b3a", G2 = "#d9b45f", G3 = "#7d5f24";
    // bracelet: three-row links running off the top and bottom
    const links = (y0, y1) => { let o = `<path d="M88 ${y0} V${y1} M212 ${y0} V${y1} M122 ${y0} V${y1} M178 ${y0} V${y1}"/>`; for (let y = y0; y <= y1; y += 26) o += `<path d="M88 ${y} H122 M178 ${y} H212"/><path d="M122 ${y + 13} H178"/>`; return o; };
    const tach = [60, 65, 70, 75, 80, 90, 100, 110, 120, 130, 150, 170, 200, 240, 300, 400, 500];
    const bez = tach.map((v) => { const a = ((3600 / v) * 6) % 360, [x, y] = P(a, 118.5); return `<text x="${x.toFixed(1)}" y="${(y + 2.6).toFixed(1)}" text-anchor="middle" font-size="7.4" fill="${G2}" stroke="none" font-family="${F}">${v}</text>`; }).join("");
    const bezDots = tach.map((v) => { const [x, y] = P(((3600 / v) * 6) % 360, 111.5); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r=".9" fill="${G2}" stroke="none"/>`; }).join("");
    const track = Array.from({ length: 240 }, (_, i) => L(i * 1.5, 94, i % 4 ? 90 : 87.5, `stroke-width="${i % 4 ? 0.35 : 0.6}"`)).join("");
    const idx = [];
    for (let h = 0; h < 12; h++) { if (h === 3) continue; const [x1, y1] = P(h * 30, 85), [x2, y2] = P(h * 30, h % 3 ? 74 : 70);
      idx.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${G2}" stroke-width="${h % 3 ? 3.2 : 4}" stroke-linecap="butt"/>`); }
    const R = 26;
    const sub = (x, y, id, labels, marks) => {
      let o = `<circle cx="${x}" cy="${y}" r="${R}" fill="none"/>`;
      for (let i = 0; i < marks; i++) { const a = (i * 2 * Math.PI) / marks, big = i % (marks / labels.length) === 0;
        o += `<line x1="${(x + R * Math.sin(a)).toFixed(2)}" y1="${(y - R * Math.cos(a)).toFixed(2)}" x2="${(x + (R - (big ? 4.5 : 2.5)) * Math.sin(a)).toFixed(2)}" y2="${(y - (R - (big ? 4.5 : 2.5)) * Math.cos(a)).toFixed(2)}" stroke-width="${big ? 0.8 : 0.35}"/>`; }
      o += labels.map((l, i) => { const a = (i * 2 * Math.PI) / labels.length; return `<text x="${(x + (R - 11) * Math.sin(a)).toFixed(1)}" y="${(y - (R - 11) * Math.cos(a) + 2.3).toFixed(1)}" text-anchor="middle" font-size="6.2" fill="${G2}" stroke="none" font-family="${F}">${l}</text>`; }).join("");
      return o + `<g id="${id}"><line x1="${x}" y1="${y + 4}" x2="${x}" y2="${y - R + 5}" stroke="${G2}" stroke-width="1.3" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="2.6" fill="none" stroke="${G2}" stroke-width=".9"/></g>`;
    };
    const hand = (id, len, w) => `<g id="${id}"><path d="M${c - w} ${cy + 14} L${c - w * 0.75} ${cy - len + 14} L${c} ${cy - len} L${c + w * 0.75} ${cy - len + 14} L${c + w} ${cy + 14} Z" fill="none" stroke="${G2}" stroke-width="1.1" stroke-linejoin="round"/><line x1="${c}" y1="${cy - len + 16}" x2="${c}" y2="${cy - 12}" stroke="${G2}" stroke-width=".6"/></g>`;
    return `<svg viewBox="0 0 300 440" aria-label="Watch" id="watchSvg" style="cursor:pointer">
      <defs><linearGradient id="braceFade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="440"><stop offset="0" stop-color="${G}" stop-opacity="0"/><stop offset=".19" stop-color="${G}"/><stop offset=".81" stop-color="${G}"/><stop offset="1" stop-color="${G}" stop-opacity="0"/></linearGradient></defs>
      <g fill="none" stroke="${G}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">
        <g stroke="url(#braceFade)">${links(0, 92)}${links(348, 440)}</g>
        <path d="M88 92 C76 112 66 140 62 170 M212 92 C224 112 234 140 238 170 M88 348 C76 328 66 300 62 270 M212 348 C224 328 234 300 238 270"/>
        <path d="M84 98 H216 M84 342 H216" stroke="${G3}"/>
        <rect x="273" y="204" width="13" height="32" rx="3"/>${Array.from({ length: 7 }, (_, i) => `<line x1="${275 + i * 1.6}" y1="205" x2="${275 + i * 1.6}" y2="235" stroke-width=".4"/>`).join("")}
        <g transform="rotate(-30 ${c} ${cy})"><rect x="${c + 128}" y="${cy - 9}" width="12" height="18" rx="2.5"/><line x1="${c + 124}" y1="${cy - 5}" x2="${c + 128}" y2="${cy - 5}"/><line x1="${c + 124}" y1="${cy + 5}" x2="${c + 128}" y2="${cy + 5}"/></g>
        <g transform="rotate(30 ${c} ${cy})"><rect x="${c + 128}" y="${cy - 9}" width="12" height="18" rx="2.5"/><line x1="${c + 124}" y1="${cy - 5}" x2="${c + 128}" y2="${cy - 5}"/><line x1="${c + 124}" y1="${cy + 5}" x2="${c + 128}" y2="${cy + 5}"/></g>
        <circle cx="${c}" cy="${cy}" r="128" fill="none" stroke-width="1.2"/>
        <circle cx="${c}" cy="${cy}" r="125.5" stroke="${G3}" stroke-width=".6"/>
        <circle cx="${c}" cy="${cy}" r="108"/>
        <circle cx="${c}" cy="${cy}" r="104" stroke="${G3}" stroke-width=".6"/>
        ${bezDots}
        <circle cx="${c}" cy="${cy}" r="98"/>
        ${track}
        <circle cx="${c}" cy="${cy}" r="86" stroke-width=".6"/>
        ${idx.join("")}
        ${sub(c, cy - 52, "subM", ["30", "10", "20"], 30)}
        ${sub(c - 52, cy, "subS", ["60", "20", "40"], 60)}
        ${sub(c, cy + 52, "subH", ["12", "3", "6", "9"], 24)}
        <rect x="${c + 30}" y="${cy - 7.5}" width="22" height="15" rx="1"/><rect x="${c + 53}" y="${cy - 7.5}" width="14" height="15" rx="1"/>
      </g>
      ${bez}
      <path id="tachArc" d="M ${P(9, 118.5)[0]} ${P(9, 118.5)[1]} A 118.5 118.5 0 0 1 ${P(38, 118.5)[0]} ${P(38, 118.5)[1]}" fill="none"/>
      <text font-size="7" letter-spacing="1.5" fill="${G2}" font-family="${F}" dy="2.6"><textPath href="#tachArc">BLUMENFELD</textPath></text>
      <text id="wDay" x="${c + 41}" y="${cy + 3}" text-anchor="middle" font-size="7.5" fill="${G2}" font-family="${F}">MON</text>
      <text id="wDate" x="${c + 60}" y="${cy + 3}" text-anchor="middle" font-size="8" fill="${G2}" font-family="${F}">1</text>
      ${hand("hh", 60, 4.6)}${hand("mm", 92, 3.6)}
      <g id="cs"><line x1="${c}" y1="${cy + 24}" x2="${c}" y2="${cy - 96}" stroke="${G2}" stroke-width="1" stroke-linecap="round"/><path d="M${c - 2.2} ${cy - 84} L${c} ${cy - 96} L${c + 2.2} ${cy - 84} Z" fill="${G2}"/><circle cx="${c}" cy="${cy + 18}" r="3.2" fill="none" stroke="${G2}" stroke-width="1"/></g>
      <circle cx="${c}" cy="${cy}" r="4.6" fill="none" stroke="${G2}" stroke-width="1.2"/><circle cx="${c}" cy="${cy}" r="1.3" fill="${G2}"/>
    </svg>`;
  }
  // Chronograph: tap to start/stop, double-tap to reset. Kept for the session.
  const chrono = { run: false, start: 0, acc: 0 };
  const chronoMs = () => chrono.acc + (chrono.run ? performance.now() - chrono.start : 0);
  let lastTap = 0;
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#watchSvg")) return;
    const now = performance.now();
    if (now - lastTap < 320) { chrono.run = false; chrono.acc = 0; lastTap = 0; if (navigator.vibrate) navigator.vibrate(20); return; }
    lastTap = now;
    if (chrono.run) { chrono.acc += now - chrono.start; chrono.run = false; } else { chrono.start = now; chrono.run = true; }
    if (navigator.vibrate) navigator.vibrate(10);
  });
  const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit", day: "numeric", weekday: "short" });
  const rot = (id, deg, x = WX, y = WY) => { const el = document.getElementById(id); if (el) el.setAttribute("transform", `rotate(${deg.toFixed(3)} ${x} ${y})`); };
  function tickWatch() {
    if (!document.hidden && document.getElementById("hh")) {
      const now = new Date(), p = Object.fromEntries(NY.formatToParts(now).map((x) => [x.type, x.value]));
      const beat = Math.floor(now.getMilliseconds() / 125) * 125;
      const s = +p.second + beat / 1000, m = +p.minute + s / 60, h = (+p.hour % 12) + m / 60;
      rot("hh", h * 30); rot("mm", m * 6);
      rot("subS", s * 6, WX - 52, WY);
      const cm = Math.floor(chronoMs() / 125) * 125 / 1000; // chrono seconds, in 1/8 beats
      rot("cs", (cm % 60) * 6); rot("subM", ((cm / 60) % 30) * 12, WX, WY - 52); rot("subH", ((cm / 3600) % 12) * 30, WX, WY + 52);
      const d = document.getElementById("wDate");
      if (d && d.textContent !== p.day) d.textContent = p.day;
      const w = document.getElementById("wDay"), wd = String(p.weekday || "").toUpperCase();
      if (w && w.textContent !== wd) w.textContent = wd;
    }
    // Hands only move in 1/8-second beats, so update 8 times a second instead of every frame.
    setTimeout(tickWatch, 125 - (Date.now() % 125) + 2);
  }
  tickWatch();

  // ---------- Home: hero, greeting, today's agenda, then a bento of live panels ----------
  function pHome() {
    const today = todayKey(), now = new Date(), hr = now.getHours();
    const open = (D.work || []).filter((t) => !t.done);
    const doneToday = (D.work || []).filter((t) => t.done && t.doneAt && dkey(new Date(t.doneAt)) === today).length;
    const dueNow = open.filter((t) => t.due && t.due <= today);
    const nP = open.filter((t) => catOf(t) === "personal").length, nW = open.length - nP;

    // Agenda: due/overdue tasks + packages arriving today
    const pk = {}; for (const p of D.pkgs.filter((p) => !p.archived)) (pk[pkgBucket(p)] ||= []).push(p);
    const tl = [];
    dueNow.forEach((t) => tl.push({ t: t.due < today ? "00:00" : t.time || "99:97", when: t.due < today ? "Overdue" : t.time ? clk(t.time) : "Today", what: t.text, c: t.due < today ? "#ff9585" : catOf(t) === "work" ? "#e2c060" : "#b9d98f", href: "todo" }));
    (pk.today || []).forEach((p) => tl.push({ t: "99:99", when: "Arriving", what: p.label || p.from || "Package", c: "#8fb8ff", href: "pkgs" }));
    tl.sort((x, y) => x.t.localeCompare(y.t));
    const next = open.filter((t) => t.due && t.due > today).sort((a, b) => a.due.localeCompare(b.due))[0];
    const agenda = `<a class="lux today" href="#todo" style="--i:1"><div class="lux-h"><span>Today’s agenda</span><span class="chev">›</span></div>
      ${tl.length ? `<div class="tl">${tl.slice(0, 4).map((x) => `<div class="tl-r" data-act="tl" data-id="${x.href}"><span class="tl-n" style="--c:${x.c}"></span><span class="tl-w">${esc(x.when)}</span><span class="tl-t">${esc(x.what)}</span></div>`).join("")}${tl.length > 4 ? `<div class="tl-more">+${tl.length - 4} more</div>` : ""}</div>`
        : `<div class="tl-clear">Clear day.${next ? ` Next up: <b>${esc(next.text)}</b> · ${esc(fmtDay(next.due))}` : ""}</div>`}</a>`;

    // Money panel
    let moneyP;
    if (money?.ready) {
      const mv = moneyView(), sh = mv.shown, sum = (f) => sh.filter(f).reduce((x, a) => x + (+a.balance || 0), 0);
      const bank = sum((a) => a.type !== "credit" && !isVenmo(a)), ven = sum((a) => a.type !== "credit" && isVenmo(a)), owe = sum((a) => a.type === "credit");
      const cash = bank + ven, net = cash - owe, tot = cash + Math.max(owe, 0) || 1;
      const seen = new Set(), logos = sh.filter((a) => { const k = (a.institution || a.name || "").toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
      moneyP = `<a class="bx bx-money" href="#money" style="--i:2"><div class="bx-h"><span>Net position</span><span class="bx-logos">${logos.map((a) => bankLogo(a, "sm")).join("")}</span></div>
        <div class="bx-big ${net < 0 ? "owe" : ""}"><span data-count="${Math.round(net)}" data-fmt="usd">${usd(net, false)}</span></div>
        <div class="mbar"><i style="--w:${((bank / tot) * 100).toFixed(1)}%;--c:linear-gradient(90deg,#a87a1e,#f6dd8c)"></i><i style="--w:${((ven / tot) * 100).toFixed(1)}%;--c:#3d95ce"></i><i style="--w:${((Math.max(owe, 0) / tot) * 100).toFixed(1)}%;--c:#c4584a"></i></div>
        <div class="bx-legend"><span><i style="background:#e2c060"></i>Bank ${usd(bank, false)}</span><span><i style="background:#3d95ce"></i>Venmo ${usd(ven, false)}</span><span><i style="background:#c4584a"></i>Cards ${usd(owe, false)}</span></div></a>`;
    } else moneyP = `<a class="bx bx-money" href="#money" style="--i:2"><div class="bx-h"><span>Net position</span></div><div class="bx-big dim">${money ? "—" : "Loading…"}</div><div class="sub">${money ? esc(money.why || "") : ""}</div></a>`;

    // To-Do ring: today's progress
    const goal = doneToday + dueNow.length, pct = goal ? doneToday / goal : open.length ? 0 : 1, C = 2 * Math.PI * 34;
    const todoP = `<a class="bx bx-todo" href="#todo" style="--i:3"><div class="bx-h"><span>To-Do</span></div>
      <div class="ring"><svg viewBox="0 0 80 80"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6dd8c"/><stop offset="1" stop-color="#a87a1e"/></linearGradient></defs>
        <circle cx="40" cy="40" r="34" class="ring-t"/><circle cx="40" cy="40" r="34" class="ring-a" style="--C:${C.toFixed(1)};--o:${(C * (1 - pct)).toFixed(1)}"/></svg>
        <div class="ring-v"><b data-count="${open.length}">${open.length}</b><small>open</small></div></div>
      <div class="bx-split"><span><b>${nP}</b> Personal</span><span><b>${nW}</b> Work</span></div>
      ${dueNow.length ? `<div class="bx-note">${dueNow.length} due today${doneToday ? ` · ${doneToday} done` : ""}</div>` : doneToday ? `<div class="bx-note">${doneToday} done today</div>` : ""}</a>`;

    // Tracking pipeline
    const st = [["pre", "Label"], ["transit", "Ship"], ["tmrw", "Tmrw"], ["today", "Today"], ["del", "Done"]];
    const nToday = (pk.today || []).length, nAct = ["pre", "transit", "tmrw", "today"].reduce((x, k) => x + (pk[k] || []).length, 0);
    const trackP = `<a class="bx bx-track" href="#pkgs" style="--i:4"><div class="bx-h"><span>Tracking</span></div>
      <div class="bx-mid"><b data-count="${nToday}">${nToday}</b><small>${nToday === 1 ? "arriving today" : "arriving today"}</small></div>
      <div class="pipe">${st.map(([k, n]) => `<div class="pipe-s ${(pk[k] || []).length ? "on" : ""} ps-${k}"><i>${(pk[k] || []).length || ""}</i><small>${n}</small></div>`).join("")}</div>
      <div class="bx-note">${nAct ? `${nAct} on the way` : "Nothing on the way"}</div></a>`;

    // Vault: passwords + documents
    const docs = PW.key ? PW.vault.docs || [] : null;
    const soon = docs ? docs.filter((d) => d.expires).map((d) => [d, Math.round((new Date(d.expires + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5)]).filter(([, n]) => n <= 60).sort((a, b) => a[1] - b[1])[0] : null;
    const vaultP = `<div class="bx bx-vault" style="--i:5"><a href="#keys">${svg("lock")}<div><b>${PW.key ? PW.vault.items.length : "Locked"}</b><small>Passwords</small></div></a>
      <a href="#docs">${svg("id")}<div><b>${docs ? docs.length : "Locked"}</b><small>${soon ? `${esc(soon[0].name || dt(soon[0].type)[1])} ${soon[1] < 0 ? "expired" : `expires in ${soon[1]}d`}` : "Documents"}</small></div></a></div>`;

    const greet = hr < 5 ? "Up late" : hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    return `<section class="hero">
        <div class="spot"></div>
        <div class="duo"><div class="combo">
          <div class="watch">${watchSVG()}</div>
          <figure class="us"><picture><source srcset="/us.webp?v=6" type="image/webp"><img src="/us.png?v=6" alt="Jeff and Lindsey" draggable="false"></picture></figure>
        </div></div>
      </section>
      <div class="greet"><h2>${greet}, Jeff</h2><span>${now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span></div>
      ${agenda}
      <div class="bento">${moneyP}${todoP}${trackP}${vaultP}</div>`;
  }

  // ---------- To-Do: one list, two categories (Personal / Work). Each category has its own lists. ----------
  const WK = { cat: "personal", sec: "", showDone: false };
  const CATN = { personal: "Personal", work: "Work" };
  const catOf = (x) => (x.cat === "personal" ? "personal" : "work");
  const wSecs = (cat = WK.cat) => (D.wsec || []).filter((x) => catOf(x) === cat).sort((a, b) => (a.order || 0) - (b.order || 0));
  const tasksIn = (cat = WK.cat) => (D.work || []).filter((t) => catOf(t) === cat);
  const WREMS = [[0, "At due time"], [15, "15 min"], [30, "30 min"], [60, "1 hour"], [120, "2 hours"], [1440, "1 day"], [2880, "2 days"], [10080, "1 week"]];
  function wkWhen(t) {
    const today = todayKey();
    if (!t.due) return "";
    const lbl = t.due === today ? "Today" : t.due === dAdd(today, 1) ? "Tomorrow" : fmtDay(t.due);
    return `${lbl}${t.time ? " · " + clk(t.time) : ""}`;
  }
  function pTodo() {
    const today = todayKey(), cat = WK.cat, all = tasksIn(cat), secs = wSecs(cat);
    if (WK.sec && !secs.some((x) => x.name === WK.sec)) WK.sec = "";
    const inSec = (t) => !WK.sec || t.section === WK.sec;
    const sortT = (a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (a.time || "").localeCompare(b.time || "") || (a.priority === "high" ? -1 : b.priority === "high" ? 1 : 0);
    const open = all.filter((t) => !t.done && inSec(t)).sort(sortT);
    const done = all.filter((t) => t.done && inSec(t)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const row = (t) => `<div class="item wk ${t.done ? "done" : ""} ${t.priority === "high" ? "hi" : ""}">
      <button class="chk ${t.done ? "on" : ""}" data-act="wk-toggle" data-id="${t.id}">${t.done ? "✓" : ""}</button>
      <div class="grow" data-act="wk-edit" data-id="${t.id}" style="cursor:pointer"><div class="t">${t.priority === "high" ? '<span class="wk-hi">!</span>' : ""}${esc(t.text)}</div>
      ${t.due || t.notes ? `<div class="sub">${[t.due ? `<span style="color:${!t.done && t.due < today ? "var(--bad)" : !t.done && t.due === today ? "var(--warn)" : ""}">${wkWhen(t)}</span>` : "", t.notes ? esc(t.notes.slice(0, 60)) : ""].filter(Boolean).join(" · ")}</div>` : ""}</div>
      ${!t.done ? `<button class="wk-bell ${t.remind && t.due ? "on" : ""}" data-act="wk-bell" data-id="${t.id}" aria-label="Reminder">${svg(t.remind && t.due ? "bell" : "belloff")}</button>` : ""}</div>`;
    const cnt = (c, f = () => true) => tasksIn(c).filter((t) => !t.done && f(t)).length;
    const seg = `<div class="seg" style="margin-top:12px">${["personal", "work"].map((c) => `<button class="${cat === c ? "on" : ""}" data-act="wk-cat" data-id="${c}">${CATN[c]} Lists <small>${cnt(c) || ""}</small></button>`).join("")}</div>`;
    const chips = `<div class="pv-chips"><button class="${!WK.sec ? "on" : ""}" data-act="wk-sec" data-id="">All ${cnt(cat) || ""}</button>${secs.map((x) => `<button class="${WK.sec === x.name ? "on" : ""}" data-act="wk-sec" data-id="${esc(x.name)}">${esc(x.name)} ${cnt(cat, (t) => t.section === x.name) || ""}</button>`).join("")}<button class="wk-newsec" data-act="wk-secs">${secs.length ? "Edit lists" : "+ New list"}</button></div>`;
    const add = `<form class="card wk-add" data-form="wk-add"><div class="row"><input name="text" placeholder="Add a ${cat === "work" ? "work" : "personal"} task…" class="grow" required autocomplete="off"><button class="btn">Add</button></div>
      <div class="wk-opts">${secs.length ? `<select name="section"><option value="">No list</option>${secs.map((x) => `<option ${WK.sec === x.name ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : ""}
      <input name="due" type="date"><label class="wk-flag"><input type="checkbox" name="hi"><span>! High</span></label></div></form>`;
    let body;
    if (!open.length) body = `<div class="empty">Nothing open${WK.sec ? " in " + esc(WK.sec) : ""}.</div>`;
    else if (WK.sec || !secs.length) body = `<div class="list">${open.map(row).join("")}</div>`;
    else body = [...secs.map((x) => [x.name, open.filter((t) => t.section === x.name)]), ["Other", open.filter((t) => !t.section || !secs.some((x) => x.name === t.section))]].filter(([, l]) => l.length).map(([n, l]) => `<h3 class="pw-h">${esc(n)} <span>${l.length}</span></h3><div class="list">${l.map(row).join("")}</div>`).join("");
    const perm = typeof Notification !== "undefined" ? Notification.permission : "default";
    const alerts = perm === "granted" ? "" : `<div class="card" style="margin-top:12px"><div class="row"><div class="grow"><div style="font-weight:600">Push notifications</div><div class="sub">Turn on to get task reminders on this phone.</div></div><button class="btn sm" data-act="push-on">Turn on</button></div></div>`;
    return top("To-Do") + seg + alerts + add + chips + body
      + (done.length ? `<h3><button class="icon" data-act="wk-showdone" style="font-size:13px;color:var(--mute)">${WK.showDone ? "▾" : "▸"} Done (${done.length})</button></h3>${WK.showDone ? `<div class="list">${done.slice(0, 50).map(row).join("")}</div>` : ""}` : "");
  }
  function wkForm(t = {}) {
    const cat = t.id ? catOf(t) : t.cat || WK.cat, rems = t.rems && t.rems.length ? t.rems : [0];
    const secOpts = (c, sel) => `<option value="">No list</option>${wSecs(c).map((x) => `<option ${sel === x.name ? "selected" : ""}>${esc(x.name)}</option>`).join("")}<option value="__new">+ New list…</option>`;
    sheet(`<h2>${t.id ? "Edit" : "New"} task</h2><form data-form="wk-save" data-id="${t.id || ""}">
      <label>Task</label><input name="text" value="${esc(t.text || "")}" required>
      <div class="cal-2"><div><label>Category</label><select name="cat"><option value="personal" ${cat === "personal" ? "selected" : ""}>Personal</option><option value="work" ${cat === "work" ? "selected" : ""}>Work</option></select></div>
        <div><label>List</label><select name="section">${secOpts(cat, t.section)}</select></div></div>
      <div class="cal-2"><div><label>Due</label><input type="date" name="due" value="${esc(t.due || "")}"></div><div><label>Time</label><input type="time" name="time" value="${esc(t.time || "")}"></div></div>
      <label>Priority</label><select name="priority"><option value="normal">Normal</option><option value="high" ${t.priority === "high" ? "selected" : ""}>High</option></select>
      <label class="wk-sw"><input type="checkbox" name="remind" ${t.remind ? "checked" : ""}><span class="wk-swt"></span><b>Remind me</b></label>
      <div class="wk-rem" ${t.remind ? "" : "hidden"}><div class="cal-rems">${WREMS.map(([v, n]) => `<label class="cal-rem"><input type="checkbox" name="rem" value="${v}" ${rems.includes(v) ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
        <div class="sub">Reminders go out before the due time (9 AM if no time is set). A due date is needed.</div></div>
      <label>Notes</label><textarea name="notes">${esc(t.notes || "")}</textarea>
      <div class="actions">${t.id ? `<button type="button" class="btn danger" data-act="wk-del" data-id="${t.id}">Delete</button>` : ""}<span class="sp"></span><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn">Save</button></div></form>`);
    const F = document.querySelector('form[data-form="wk-save"]');
    F.remind.addEventListener("change", () => { F.querySelector(".wk-rem").hidden = !F.remind.checked; if (F.remind.checked && !F.due.value) F.due.value = todayKey(); });
    F.cat.addEventListener("change", () => { F.section.innerHTML = secOpts(F.cat.value, ""); });
    F.section.addEventListener("change", async () => { if (F.section.value !== "__new") return; const n = (prompt("New list name") || "").trim(); if (!n) { F.section.value = ""; return; } await save("wsec", { name: n, cat: F.cat.value, order: Date.now() }); F.section.innerHTML = secOpts(F.cat.value, n); });
  }
  function wkSecsSheet() {
    const secs = wSecs();
    sheet(`<h2>${CATN[WK.cat]} lists</h2><div class="sub" style="margin-bottom:10px">Make your own lists — by store, project, room, whatever works.</div>
      <div class="list">${secs.map((x, i) => `<div class="item"><div class="grow t">${esc(x.name)}</div>
        <button class="btn ghost sm" data-act="wsec-up" data-id="${x.id}" ${i ? "" : "disabled"}>↑</button><button class="btn ghost sm" data-act="wsec-ren" data-id="${x.id}">Rename</button><button class="btn ghost sm" data-act="wsec-del" data-id="${x.id}" style="color:var(--bad)">Delete</button></div>`).join("") || `<div class="empty" style="padding:14px">No lists yet.</div>`}</div>
      <form data-form="wsec-add" style="margin-top:12px"><div class="row"><input name="name" placeholder="New list name" class="grow" required><button class="btn">Add</button></div></form>
      <div class="actions"><span class="sp"></span><button class="btn ghost" data-act="close">Done</button></div>`);
  }

  // ---------- Tracking: packages on the way ----------
  const CARRIER = { usps: "USPS", ups: "UPS", fedex: "FedEx", dhl: "DHL", china: "China Post", aliex: "Cainiao / AliExpress", yanwen: "Yanwen", yun: "YunExpress", px: "4PX", ont: "OnTrac", uniuni: "UniUni", gofo: "GOFO Express", amazon: "Amazon", intl: "Intl post" };
  const CARRIER_PICK = ["usps", "ups", "fedex", "dhl", "china", "aliex", "yanwen", "yun", "px", "ont", "uniuni", "gofo", "amazon"];
  const carrierLink = (p) => {
    const n = encodeURIComponent(p.tracking);
    return { usps: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`, ups: `https://www.ups.com/track?tracknum=${n}`, fedex: `https://www.fedex.com/fedextrack/?trknbr=${n}`, dhl: `https://www.dhl.com/us-en/home/tracking/tracking-express.html?tracking-id=${n}`, intl: `https://t.17track.net/en#nums=${n}`, china: `https://t.17track.net/en#nums=${n}`, aliex: `https://global.cainiao.com/newDetail.htm?mailNoList=${n}`, yanwen: `https://t.17track.net/en#nums=${n}`, yun: `https://www.yuntrack.com/parcelTracking?id=${n}`, px: `https://t.17track.net/en#nums=${n}`, ont: `https://www.ontrac.com/tracking/?number=${n}`, gofo: `https://t.17track.net/en#nums=${n}`, uniuni: `https://www.uniuni.com/tracking/#tracking-detail?no=${n}`, amazon: "https://www.amazon.com/gp/your-account/order-history" }[p.carrier];
  };
  const statusPill = (p) => {
    if (p.carrier === "amazon") return '<span class="pill">Track in Amazon</span>';
    if (p.error) return `<span class="pill bad">${esc(p.error)}</span>`;
    const c = p.statusCode, s = esc(p.status || (D.status.parcel ? "Waiting for first check" : "Tracking not set up"));
    return `<span class="pill ${c === 0 ? "good" : c === 4 || c === 3 ? "blue" : c === 6 || c === 7 ? "bad" : c === 2 ? "warn" : ""}">${s}</span>`;
  };
  const CARB = { ups: ["UPS", "#5b3a1a", "#ffb500"], usps: ["USPS", "#1b3a6b", "#fff"], fedex: ["FedEx", "#3d1a73", "#ff8a1e"], dhl: ["DHL", "#ffcc00", "#d40511"], amazon: ["amzn", "#1a1a1a", "#ff9900"], intl: ["INTL", "#2a2a2a", "#ddd"], china: ["CHINA", "#0a6b3a", "#ffe26a"], aliex: ["CAIN", "#ff5a00", "#fff"], yanwen: ["YW", "#c8102e", "#fff"], yun: ["YUN", "#0050a0", "#fff"], px: ["4PX", "#1d2c6b", "#fff"], ont: ["ONT", "#003d79", "#ffc72c"], uniuni: ["UNI", "#6b2bd9", "#fff"], gofo: ["GOFO", "#111", "#f5c400"] };
  const pkgDay = (p) => p.expectedTs ? dkey(new Date(p.expectedTs)) : /^\d{4}-\d{2}-\d{2}/.test(p.expected || "") ? p.expected.slice(0, 10) : "";
  function pkgBucket(p) {
    const today = todayKey(), d = pkgDay(p), c = p.statusCode;
    if (p.delivered || c === 0) return "del";
    if (c === 4 || d === today) return "today";
    if (d === dAdd(today, 1)) return "tmrw";
    if (p.carrier !== "amazon" && (c === undefined || c === 5 || c === 8)) return "pre";
    return "transit";
  }
  const PKG_SECS = [["today", "Arriving Today", "#8fb8ff"], ["tmrw", "Arriving Tomorrow", "#e2c060"], ["transit", "In Transit", "#c9b48a"], ["pre", "Not Shipped Yet", "#8a8370"], ["del", "Delivered", "#6fd58f"]];
  function pPkgs() {
    const live = D.pkgs.filter((p) => !p.archived), by = {};
    for (const p of live) (by[pkgBucket(p)] ||= []).push(p);
    const row = (p) => {
      const open = ui.open[p.id], cb = CARB[p.carrier] || CARB.intl, d = pkgDay(p), bad = p.statusCode === 6 || p.statusCode === 7;
      const right = p.delivered ? (p.deliveredSeen ? ago(p.deliveredSeen) : "Delivered") : p.statusCode === 4 ? "Out today" : d && d !== todayKey() ? fmtDay(d).replace(/^\w+, /, "") : p.carrier === "amazon" ? "Amazon app" : "";
      return `<div class="pk ${open ? "open" : ""}"><div class="pk-r" data-act="pkg-open" data-id="${p.id}">
        <span class="pk-c" style="background:${cb[1]};color:${cb[2]}">${cb[0]}</span>
        <div class="pk-m"><div class="pk-t">${esc(p.label || p.from || "Package")}</div><div class="pk-s ${bad ? "bad" : ""}">${esc(p.error || (bad ? p.status + " · " : "") + (p.summary || p.status || (D.status.parcel ? "Waiting for first scan" : "Tracking not set up")))}</div></div>
        ${right ? `<span class="pk-e">${esc(right)}</span>` : ""}</div>
        ${open ? `<div class="pk-x"><div class="sub" style="margin-bottom:6px">${CARRIER[p.carrier] || ""} · ${esc(p.tracking)}${p.from ? " · " + esc(p.from) : ""}</div>
          ${(p.events || []).slice(0, 8).map((e) => `<div class="ev">${esc(e.event)}<small>${esc([e.location, e.date].filter(Boolean).join(" · "))}</small></div>`).join("") || `<div class="note">No scans yet.</div>`}
          <div class="pk-cr"><span class="sub">Wrong carrier? Change it:</span><select data-pkcar="${p.id}">${CARRIER_PICK.concat(CARRIER_PICK.includes(p.carrier) ? [] : [p.carrier]).map((k) => `<option value="${k}" ${p.carrier === k ? "selected" : ""}>${CARRIER[k] || k}</option>`).join("")}</select></div>
          <div class="actions"><a class="btn ghost sm" href="${carrierLink(p)}" target="_blank" rel="noopener">Carrier site</a><span class="sp"></span><button class="btn danger sm" data-act="pkg-del" data-id="${p.id}">Delete</button></div></div>` : ""}</div>`;
    };
    const secs = PKG_SECS.filter(([k]) => by[k]?.length).map(([k, n, c]) => `<div class="pk-h" style="--c:${c}"><i></i>${n}<b>${by[k].length}</b>${k === "del" ? "<small>clears after 24 hrs</small>" : ""}</div>
      <div class="pk-l">${by[k].sort((a, b) => (pkgDay(a) || "9").localeCompare(pkgDay(b) || "9") || (b.createdAt || 0) - (a.createdAt || 0)).map(row).join("")}</div>`).join("");
    const add = `<form class="pk-add" data-form="pkg-add"><input name="tracking" placeholder="Paste a tracking number" autocomplete="off" required><button class="btn">Track</button>
      <div class="pk-add2" hidden><input name="label" placeholder="What is it?"><input name="from" placeholder="From"><select name="carrier" class="pk-car"><option value="">Auto</option>${CARRIER_PICK.map((k) => `<option value="${k}">${CARRIER[k]}</option>`).join("")}</select></div><div class="sub pk-cg" id="cg"></div></form>`;
    const pushOff = typeof Notification === "undefined" || Notification.permission !== "granted";
    return top("Tracking", `<button class="btn ghost sm" data-act="pkg-check">Check now</button>`) + add
      + (!D.status.parcel ? `<div class="card"><div class="sub">Tracking key isn’t set on this project yet — packages are saved but won’t update.</div></div>` : "")
      + (secs || `<div class="empty">Nothing on the way.</div>`)
      + (pushOff ? `<div class="card" style="margin-top:14px"><div class="row"><div class="grow"><div style="font-weight:600">Delivery alerts</div><div class="sub" id="pushst">${pushState()}</div></div><button class="btn sm" data-act="push-on">Turn on</button></div></div>` : "")
      + `<div class="sub" style="text-align:center;margin-top:14px">Updates every 10 minutes</div>`;
  }
  const guessCarrier = (t) => { t = String(t || "").replace(/\s+/g, "").toUpperCase();
    return /^TBA\d+$/.test(t) ? "amazon" : /^GF[A-Z]{0,3}\d{8,}$/.test(t) ? "gofo" : /^1Z[0-9A-Z]{16}$/.test(t) ? "ups" : /^[A-Z]{2}\d{9}CN$/.test(t) ? "china" : /^[A-Z]{2}\d{9}YP$/.test(t) ? "yanwen" : /^YT\d{16}$/.test(t) ? "yun"
      : /^(LP\d{12,16}|CAINIAO\w+|CNUS\w+)$/.test(t) ? "aliex" : /^4PX\w+$/.test(t) ? "px" : /^UUS\w+$/.test(t) ? "uniuni" : /^[A-Z]{2}\d{11}$/.test(t) ? "china"
      : /^(420\d{5}(\d{4})?)?9\d{19,25}$|^[A-Z]{2}\d{9}US$/.test(t) ? "usps" : /^(\d{12}|\d{15}|\d{20})$/.test(t) ? "fedex" : /^\d{10,11}$|^JJD/.test(t) ? "dhl" : /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(t) ? "intl" : "usps"; };
  function pushState() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone: Share → Add to Home Screen, then open Life from that icon." : "This browser can’t do notifications.";
    if (!D.status.push) return "Push keys aren’t set on the project yet.";
    return Notification.permission === "granted" ? "On — you’ll get updates and deliveries." : Notification.permission === "denied" ? "Blocked in settings for this browser." : "Off";
  }
  async function pushOn() {
    try {
      const { key } = await api("push/key");
      if (!key) return toast("Push keys aren’t set yet");
      const reg = await navigator.serviceWorker.register("/sw.js");
      if ((await Notification.requestPermission()) !== "granted") return toast("Notifications not allowed");
      const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (key.length % 4)) % 4));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
      await api("push/sub", { method: "POST", body: { sub: sub.toJSON(), device: navigator.userAgent.slice(0, 80) } });
      await api("push/test", { method: "POST" });
      toast("Alerts on"); render();
    } catch (e) { toast(e.message); }
  }

  // ---------- Money ----------
  const BANKS = [[/venmo/i, "venmo.com", "#3d95ce"], [/members\s*1st|members first/i, "members1st.org", "#00467f"], [/capital\s*one/i, "capitalone.com", "#004977"]];
  function bankLogo(a, size = "") {
    const t = `${a.institution || ""} ${a.name || ""}`, m = BANKS.find(([r]) => r.test(t));
    const ini = (a.institution || a.name || "?").replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    return `<span class="bk ${size}" style="--bk:${m ? m[2] : "#3a3326"}">${m ? `<img src="/favicon/${m[1]}" alt="" onerror="this.remove()">` : ""}<em>${esc(ini)}</em></span>`;
  }
  const isVenmo = (a) => /venmo/i.test(`${a.institution || ""} ${a.name || ""}`);
  function pMoney() {
    const head = top("Money", `<button class="btn ghost sm" data-act="money-refresh">${money?.syncing ? "Syncing…" : "Sync"}</button>`);
    if (!money || (money.syncing && !money.ready)) return head + `<div class="empty">${money?.syncing ? "Syncing with your banks…" : "Loading…"}</div>`;
    if (!money.ready) return head + `<div class="card"><div style="font-weight:600">Bank + Venmo</div><div class="sub">${esc(money.why)}. Balances and transactions will come straight from Blumenfeld Finance’s Plaid connections.</div></div>`;
    const mv = moneyView(), edit = ui.moneyEdit, accts = edit ? mv.all : mv.shown, nHid = mv.all.length - mv.shown.length;
    const live = (l) => l.filter((a) => !hiddenAccts.has(a.id));
    const sec = {
      bank: accts.filter((a) => a.type !== "credit" && !isVenmo(a)),
      venmo: accts.filter((a) => a.type !== "credit" && isVenmo(a)),
      credit: accts.filter((a) => a.type === "credit"),
    };
    const tot = (k) => live(sec[k]).reduce((x, a) => x + (+a.balance || 0), 0);
    const acct = (a) => { const off = hiddenAccts.has(a.id);
      return `<div class="ac"${off ? ' style="opacity:.4"' : ""}>${bankLogo(a)}<div class="ac-m"><div class="ac-n">${esc(a.name)}</div>${a.mask ? `<div class="ac-k">••${esc(a.mask)}</div>` : ""}</div>
        <div class="ac-v ${a.type === "credit" && +a.balance > 0 ? "owe" : ""}">${usd(a.balance)}</div>${edit ? `<button class="btn ${off ? "" : "ghost "}sm" data-act="acct-hide" data-id="${esc(a.id)}">${off ? "Show" : "Hide"}</button>` : ""}</div>`; };
    const block = (k, n) => sec[k].length ? `<div class="mb"><div class="mb-h"><span>${n}</span><b class="${k === "credit" ? "owe" : ""}">${usd(tot(k))}</b></div>${sec[k].map(acct).join("")}</div>` : "";
    const tx = mv.transactions.slice(0, ui.txAll ? 60 : 8);
    return head + `<div class="mstrip"><div><i>Banking</i><b>${usd(tot("bank"), false)}</b></div><div><i>Venmo</i><b>${usd(tot("venmo"), false)}</b></div><div><i>Cards owed</i><b class="owe">${usd(tot("credit"), false)}</b></div></div>
      ${(money.syncErrors || []).length ? `<div class="card" style="margin-top:10px;border-color:rgba(255,122,107,.5)"><b style="color:#ff9585">Needs attention</b>${money.syncErrors.map((x) => `<div class="sub" style="margin-top:4px">${esc(x.bank)}: ${esc(x.error)}</div>`).join("")}<div class="sub" style="margin-top:6px">Open Blumenfeld Finance and reconnect that bank.</div></div>` : ""}
      ${block("bank", "Banking")}${block("venmo", "Venmo")}${block("credit", "Credit Cards")}
      <div class="mfoot"><span>${money.lastSync ? `Synced ${ago(Date.parse(money.lastSync))}` : ""}${nHid && !edit ? ` · ${nHid} hidden` : ""}</span><button class="lnk" data-act="money-edit">${edit ? "Done" : "Show / hide"}</button></div>
      ${tx.length ? `<div class="mb"><div class="mb-h"><span>Recent</span></div>${tx.map((x) => `<div class="tx"><div class="tx-m"><div class="tx-n">${esc(x.name)}</div><div class="tx-k">${esc(/^\d{4}-\d{2}-\d{2}$/.test(x.date) ? fmtDay(x.date).replace(/^\w+, /, "") : x.date || "")}${x.pending ? " · pending" : ""} · ${esc(x.account || "")}</div></div><div class="tx-v ${x.amount < 0 ? "in" : ""}">${x.amount < 0 ? "+" : "−"}${usd(Math.abs(x.amount))}</div></div>`).join("")}
        ${mv.transactions.length > 8 ? `<button class="lnk mb-more" data-act="tx-all">${ui.txAll ? "Show less" : `Show all ${Math.min(60, mv.transactions.length)}`}</button>` : ""}</div>` : ""}`;
  }

  // Image helpers (used by Documents)
  function loadImage(file) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => res({ im, u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("Couldn’t read " + file.name)); }; im.src = u; });
  }
  const toBlob = (c, q) => new Promise((r) => c.toBlob(r, "image/jpeg", q));

  // ---------- Passwords: encrypted on this phone with your master password; the server only stores ciphertext ----------
  const PW = { key: null, vault: null, meta: null, q: "", cat: "", reveal: {}, err: "", busy: false, timer: 0 };
  const PW_ITER = 600000;
  const b64e = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function pwDerive(master, salt, iter) {
    // Same key as before (first 256 PBKDF2 bits as AES-GCM); the raw bytes are kept in memory only so Face ID can wrap them.
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(master), "PBKDF2", false, ["deriveBits"]);
    const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, 256));
    PW._raw = raw;
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  // ---- Face ID unlock: a passkey on this iPhone whose PRF secret unlocks a wrapped copy of the vault key.
  const FID_KEY = "life.fid";
  const fidSaved = () => { try { return JSON.parse(localStorage.getItem(FID_KEY) || "null"); } catch (_) { return null; } };
  const fidSupported = () => !!(window.PublicKeyCredential && navigator.credentials);
  async function fidPrf(cred, salt) {
    const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: b64d(cred) }], userVerification: "required", timeout: 60000, extensions: { prf: { eval: { first: b64d(salt) } } } } });
    const r = a.getClientExtensionResults()?.prf?.results?.first;
    if (!r) throw new Error("This iPhone can’t do Face ID unlock for web apps (needs iOS 18 or newer).");
    return new Uint8Array(r);
  }
  async function fidWrapKey(prf) { const k = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", prf), "HKDF", false, ["deriveKey"]); return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("life-faceid"), info: new Uint8Array() }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); }
  async function fidEnable() {
    if (!PW.key || !PW._raw) return toast("Unlock with your master password first");
    if (!fidSupported()) return toast("Face ID isn’t available here");
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const c = await navigator.credentials.create({ publicKey: { rp: { name: "Life" }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "Jeff · Life vault", displayName: "Life vault" }, challenge: crypto.getRandomValues(new Uint8Array(32)), pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, timeout: 60000, extensions: { prf: { eval: { first: salt } } } } });
    const cred = b64e(new Uint8Array(c.rawId));
    let prf = c.getClientExtensionResults()?.prf?.results?.first;
    prf = prf ? new Uint8Array(prf) : await fidPrf(cred, b64e(salt));
    const wk = await fidWrapKey(prf), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wk, PW._raw));
    localStorage.setItem(FID_KEY, JSON.stringify({ cred, salt: b64e(salt), iv: b64e(iv), wrap: b64e(ct), salt0: PW.meta.salt }));
    toast("Face ID unlock is on");
  }
  async function fidUnlock() {
    const f = fidSaved(); if (!f) return;
    PW.err = ""; PW.busy = true; render();
    try {
      const prf = await fidPrf(f.cred, f.salt), wk = await fidWrapKey(prf);
      const raw = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(f.iv) }, wk, b64d(f.wrap)));
      PW.meta = await api("pw");
      if (PW.meta.salt !== f.salt0) { localStorage.removeItem(FID_KEY); throw new Error("Your master password changed — use it once, then turn Face ID back on."); }
      const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      PW.vault = await pwDecrypt(key, PW.meta.data); PW.key = key; PW._raw = raw;
      await pwAfterUnlock();
    } catch (e) { PW.key = null; PW.err = /NotAllowed|cancel/i.test(e.name + e.message) ? "" : e.message; }
    PW.busy = false; render();
  }
  async function pwAfterUnlock() {
    const nn = await pwNames(); if (nn) setTimeout(() => toast(`Renamed ${nn} login${nn === 1 ? "" : "s"}`), 2600);
    const n = await pwAutoCats(nn > 0); if (n) setTimeout(() => toast(`Sorted ${n} login${n === 1 ? "" : "s"} into categories`), 300);
    pwTouch();
  }
  async function pwEncrypt(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64e(out);
  }
  async function pwDecrypt(key, data) { const raw = b64d(data); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, key, raw.slice(12)))); }
  function pwLock() { PW._raw = null; try { Object.values(DOCST.urls).forEach((u) => URL.revokeObjectURL(u)); DOCST.urls = {}; } catch (_) {} PW.key = null; PW.vault = null; PW.reveal = {}; clearTimeout(PW.timer); closeSheet(); if (["keys", "docs"].includes(route())) render(); }
  const pwTouch = () => { clearTimeout(PW.timer); if (PW.key) PW.timer = setTimeout(pwLock, 5 * 60e3); };
  let pwHidden = 0;
  document.addEventListener("visibilitychange", () => { if (document.hidden) pwHidden = Date.now(); else if (PW.key && Date.now() - pwHidden > 60e3) pwLock(); });
  ["click", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, () => PW.key && pwTouch(), { passive: true }));

  async function pwLoad() { try { PW.meta = await api("pw"); } catch (e) { PW.meta = { error: e.message }; } if (route() === "keys") render(); }
  async function pwPersist() {
    const data = await pwEncrypt(PW.key, PW.vault);
    const r = await api("pw", { method: "PUT", body: { data, salt: PW.meta.salt, iter: PW.meta.iter, ver: PW.meta.ver } });
    PW.meta = { ...PW.meta, data, ver: r.ver };
  }
  function pwGen(n = 20) {
    const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*-_=+?"], all = sets.join("");
    const rnd = (m) => { const a = new Uint32Array(1); let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= Math.floor(2 ** 32 / m) * m); return x % m; };
    const out = sets.map((s) => s[rnd(s.length)]); while (out.length < n) out.push(all[rnd(all.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join("");
  }
  const host = (u) => { try { return new URL(/^https?:/i.test(u) ? u : "https://" + u).hostname.replace(/^www\./, ""); } catch (_) { return ""; } };

  function pKeys() {
    const lockBtn = PW.key ? `<button class="btn ghost sm" data-act="pw-lock">Lock</button>` : "";
    const head = top("Passwords", PW.key ? `<button class="btn ghost sm" data-act="pw-new">+ Add</button>` : "").replace('<div style="flex:1"></div>', `<div style="flex:1"></div>${lockBtn}<span style="width:8px"></span>`);
    if (!PW.meta) { setTimeout(pwLoad, 0); return head + `<div class="empty">Loading…</div>`; }
    if (PW.meta.error) return head + `<div class="empty">${esc(PW.meta.error)}</div>`;
    if (!PW.key) {
      const first = PW.meta.empty;
      return head + `<div class="lux pw-lockcard" style="--i:0"><div class="pw-lockic">${svg("lock")}</div>
        <div class="hero-num" style="font-size:26px;text-align:center">${first ? "Create your master password" : "Locked"}</div>
        <div class="sub" style="text-align:center;margin:6px 0 16px">${first ? "Everything is encrypted on this phone with it. Nobody can reset it, not even me, so pick something you won't forget." : "Enter your master password."}</div>
        ${!first && fidSaved() ? `<button class="btn fid-btn" data-act="fid-unlock" ${PW.busy ? "disabled" : ""}>${svg("face")} Unlock with Face ID</button><div class="fid-or">or use your master password</div>` : ""}
        <form data-form="${first ? "pw-create" : "pw-unlock"}"><input name="m" type="password" autocomplete="off" placeholder="Master password" required minlength="${first ? 6 : 1}">
        ${first ? `<input name="m2" type="password" autocomplete="off" placeholder="Type it again" required style="margin-top:8px">` : ""}
        <div class="err">${esc(PW.err)}</div><button class="btn" style="width:100%;margin-top:10px" ${PW.busy ? "disabled" : ""}>${PW.busy ? "Working…" : first ? "Create vault" : "Unlock"}</button></form></div>`;
    }
    const q = PW.q.toLowerCase().trim();
    const all = [...PW.vault.items].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
    const items = all.filter((x) => (!PW.cat || (x.cat || "Other") === PW.cat) && (!q || [x.title, x.user, x.url, x.cat, x.notes].join(" ").toLowerCase().includes(q)));
    const counts = {}; all.forEach((x) => (counts[x.cat || "Other"] = (counts[x.cat || "Other"] || 0) + 1));
    const chips = `<div class="pv-chips"><button class="${!PW.cat ? "on" : ""}" data-act="pw-cat" data-id="">All ${all.length}</button>${PW_CATS.filter((c) => counts[c]).map((c) => `<button class="${PW.cat === c ? "on" : ""}" data-act="pw-cat" data-id="${esc(c)}">${esc(c)} ${counts[c]}</button>`).join("")}</div>`;
    const rowH = (x) => `<div class="item pw-item" data-act="pw-open" data-id="${x.id}">${pwAv(x)}
        <div class="grow"><div class="t">${esc(x.title)}</div><div class="sub">${esc(x.user || host(x.url) || "")}</div></div>
        <button class="btn ghost sm" data-act="pw-copy" data-id="${x.id}" data-f="pass">Copy</button></div>`;
    const groups = PW_CATS.map((c) => [c, items.filter((x) => (x.cat || "Other") === c)]).filter(([, l]) => l.length);
    const body = !items.length ? `<div class="empty">${all.length ? "No matches." : "No logins yet. Tap + Add."}</div>`
      : q || PW.cat ? `<div class="list">${items.map(rowH).join("")}</div>`
      : groups.map(([c, l]) => `<h3 class="pw-h">${esc(c)} <span>${l.length}</span></h3><div class="list">${l.map(rowH).join("")}</div>`).join("");
    return head + `<input class="pw-search" type="search" placeholder="Search name, username, site…" value="${esc(PW.q)}" data-pwsearch autocomplete="off" autocapitalize="off">${chips}${body}
      <label class="btn ghost" style="display:block;text-align:center;margin-top:16px;text-transform:none;letter-spacing:0;font-size:15px">Import from Chrome or Apple (CSV)<input type="file" accept=".csv,text/csv,text/comma-separated-values" data-pwimport hidden></label>
      <div class="sub" style="text-align:center;margin-top:14px">${fidSupported() ? `<button class="icon" data-act="${fidSaved() ? "fid-off" : "fid-on"}" style="font-size:14px;color:var(--gold2)">${fidSaved() ? "Turn off Face ID unlock" : "Turn on Face ID unlock"}</button> · ` : ""}Locks after 5 minutes idle · <button class="icon" data-act="pw-change" style="font-size:14px;color:var(--gold2)">Change master password</button></div>`;
  }
  const pwItem = (id) => PW.vault.items.find((x) => x.id === id);
  function pwOpen(x) {
    const r = PW.reveal[x.id];
    const row = (k, v, f, extra = "") => v ? `<div class="pw-row"><div class="grow"><div class="lbl">${k}</div><div class="pw-v ${f === "pass" ? "mono" : ""}">${esc(v)}</div></div>${extra}<button class="btn ghost sm" data-act="pw-copy" data-id="${x.id}" data-f="${f}">Copy</button></div>` : "";
    sheet(`<div class="pw-dh">${pwAv(x)}<div><h2 style="margin:0">${esc(x.title)}</h2><div class="sub">${esc(host(x.url) || "")}</div></div></div><div class="sub" style="margin:2px 0 6px">${esc(x.cat || "Other")}</div>
      ${row("Username", x.user, "user")}
      ${row("Password", r ? x.pass : "••••••••••", "pass", `<button class="btn ghost sm" data-act="pw-reveal" data-id="${x.id}">${r ? "Hide" : "Show"}</button>`)}
      ${x.url ? `<div class="pw-row"><div class="grow"><div class="lbl">Website</div><div class="pw-v">${esc(x.url)}</div></div><a class="btn ghost sm" href="${esc(/^https?:/i.test(x.url) ? x.url : "https://" + x.url)}" target="_blank" rel="noopener">Open</a></div>` : ""}
      ${x.notes ? `<div class="lbl" style="margin-top:12px">Notes</div><div class="gv-notes" style="margin-top:4px">${esc(x.notes)}</div>` : ""}
      <div class="actions"><button type="button" class="btn danger" data-act="pw-del" data-id="${x.id}">Delete</button><span class="sp"></span><button class="btn ghost" data-act="close">Close</button><button class="btn" data-act="pw-edit" data-id="${x.id}">Edit</button></div>`);
  }
  function pwForm(x = {}) {
    sheet(`<h2>${x.id ? "Edit login" : "Add login"}</h2><form data-form="pw-save" data-id="${x.id || ""}">
      <label>Name</label><input name="title" value="${esc(x.title)}" placeholder="e.g. Chase" required autocomplete="off">
      <label>Username or email</label><input name="user" value="${esc(x.user)}" autocomplete="off" autocapitalize="off">
      <label>Password</label><div class="row"><input name="pass" value="${esc(x.pass)}" class="grow mono" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="button" class="btn ghost sm" data-act="pw-gen">Generate</button></div>
      <label>Website</label><input name="url" value="${esc(x.url)}" placeholder="chase.com" autocomplete="off" autocapitalize="off">
      <label>Category</label><select name="cat"><option value="">Auto</option>${PW_CATS.map((c) => `<option ${x.cat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <label>Notes</label><textarea name="notes">${esc(x.notes)}</textarea>
      <div class="actions"><span class="sp"></span><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn">Save</button></div></form>`);
  }
  async function pwCopy(text) {
    try { await navigator.clipboard.writeText(text); toast("Copied"); }
    catch (_) { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); toast("Copied"); }
  }
  document.addEventListener("input", (e) => { if (e.target.matches("[data-pwsearch]")) { PW.q = e.target.value; const pos = e.target.selectionStart; render(); const s = document.querySelector("[data-pwsearch]"); if (s) { s.focus(); s.setSelectionRange(pos, pos); } } });
  async function pwSubmit(f, v) {
    const kind = f.dataset.form;
    if (kind === "pw-create" || kind === "pw-unlock") {
      PW.err = ""; PW.busy = true; render();
      try {
        if (kind === "pw-create") {
          if (v.m !== v.m2) throw new Error("Those don’t match");
          const salt = crypto.getRandomValues(new Uint8Array(16));
          PW.key = await pwDerive(v.m, salt, PW_ITER); PW.vault = { items: [] };
          PW.meta = { salt: b64e(salt), iter: PW_ITER, ver: 0 };
          await pwPersist();
        } else {
          PW.meta = await api("pw");
          const key = await pwDerive(v.m, b64d(PW.meta.salt), PW.meta.iter);
          try { PW.vault = await pwDecrypt(key, PW.meta.data); } catch (_) { throw new Error("Wrong master password"); }
          PW.key = key;
          await pwAfterUnlock();
          if (fidSupported() && !fidSaved() && !store.get("life.fid.asked")) { store.set("life.fid.asked", "1"); setTimeout(() => sheet(`<h2>Unlock with Face ID?</h2><div class="sub" style="font-size:15px;margin-bottom:6px">Next time, open Passwords and Documents with Face ID instead of typing your master password. Your master password still works.</div><div class="actions"><span class="sp"></span><button class="btn ghost" data-act="close">Not now</button><button class="btn" data-act="fid-on">Turn on Face ID</button></div>`), 400); }
        }
        pwTouch();
      } catch (e) { PW.key = null; PW.err = e.message; }
      PW.busy = false; render(); return;
    }
    if (kind === "pw-save") {
      const id = f.dataset.id, item = { id: id || newPwId(), title: v.title.trim(), user: v.user.trim(), pass: v.pass, url: v.url.trim(), notes: v.notes, at: Date.now() }; item.cat = v.cat || pwCatGuess(item);
      const i = PW.vault.items.findIndex((x) => x.id === id);
      i >= 0 ? (PW.vault.items[i] = item) : PW.vault.items.push(item);
      await pwPersist(); closeSheet(); render(); toast("Saved");
    }
    if (kind === "pw-newmaster") {
      if (v.m.length < 6) throw new Error("Use at least 6 characters");
      if (v.m !== v.m2) throw new Error("Those don’t match");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      PW.key = await pwDerive(v.m, salt, PW_ITER); PW.meta = { ...PW.meta, salt: b64e(salt), iter: PW_ITER };
      await pwPersist(); closeSheet();
      if (fidSaved()) { localStorage.removeItem(FID_KEY); toast("Master password changed — turn Face ID back on at the bottom of Passwords"); } else toast("Master password changed");
    }
  }

  // Import a CSV export from Chrome / Google Password Manager or Apple Passwords. Read and encrypted on this phone only.
  function parseCSV(t) {
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }
  async function pwImport(file) {
    if (!PW.key) return toast("Unlock first");
    const rows = parseCSV((await file.text()).replace(/^\uFEFF/, ""));
    if (rows.length < 2) return toast("That file has no passwords");
    const h = rows[0].map((x) => x.trim().toLowerCase()), col = (...names) => h.findIndex((x) => names.includes(x));
    const iT = col("name", "title"), iU = col("url", "website", "login_uri"), iN = col("username", "login_username", "login"), iP = col("password", "login_password"), iX = col("note", "notes");
    if (iP < 0) return toast("Couldn’t find a password column in that file");
    const seen = new Set(PW.vault.items.map((x) => [host(x.url) || x.title, x.user, x.pass].join("|")));
    let added = 0, dup = 0;
    for (const r of rows.slice(1)) {
      const url = (r[iU] || "").trim(), pass = r[iP] || "", user = (r[iN] || "").trim();
      if (!pass && !user) continue;
      const raw = ((iT >= 0 && r[iT]) || "").trim(), title = !raw || looksLikeHost(raw) ? brandName(url || raw) : raw;
      const sig = [host(url) || title, user, pass].join("|");
      if (seen.has(sig)) { dup++; continue; }
      seen.add(sig);
      const it = { id: newPwId(), title, user, pass, url, notes: iX >= 0 ? r[iX] || "" : "", at: Date.now() }; it.cat = pwCatGuess(it);
      PW.vault.items.push(it);
      added++;
    }
    if (added) await pwPersist();
    render();
    sheet(`<h2>Import done</h2><div class="sub" style="font-size:16px;color:#efe6cf">${added} login${added === 1 ? "" : "s"} added${dup ? ` · ${dup} duplicate${dup === 1 ? "" : "s"} skipped` : ""}.</div>
      <div class="card" style="margin-top:14px;border-color:rgba(255,122,107,.5)"><b style="color:#ff9585">Delete the export file now.</b><div class="sub" style="margin-top:6px">It holds every password in plain text. Delete it from Files (and Recently Deleted), Downloads, and anywhere you sent or saved it.</div></div>
      <div class="actions"><span class="sp"></span><button class="btn" data-act="close">Done</button></div>`);
  }
  document.addEventListener("change", (e) => { if (e.target.matches("input[data-pwimport]")) { const f = e.target.files[0]; e.target.value = ""; if (f) pwImport(f).catch((x) => toast(x.message)); } });


  // Friendly names and logos from each login's website: identity.walmart.com → "Walmart".
  const BRANDS = { tmobile: "T-Mobile", "t-mobile": "T-Mobile", paypal: "PayPal", youtube: "YouTube", linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", ebay: "eBay", icloud: "iCloud", appleid: "Apple ID", apple: "Apple", hbomax: "HBO Max", max: "Max", att: "AT&T", usaa: "USAA", irs: "IRS", ssa: "Social Security", usps: "USPS", ups: "UPS", fedex: "FedEx", dhl: "DHL", aa: "American Airlines", homedepot: "Home Depot", bestbuy: "Best Buy", lowes: "Lowe's", samsclub: "Sam's Club", capitalone: "Capital One", wellsfargo: "Wells Fargo", bankofamerica: "Bank of America", americanexpress: "American Express", amex: "American Express", chase: "Chase", citi: "Citi", creditkarma: "Credit Karma", cashapp: "Cash App", doordash: "DoorDash", ubereats: "Uber Eats", grubhub: "Grubhub", tekmetric: "Tekmetric", autovitals: "AutoVitals", autozone: "AutoZone", oreillyauto: "O'Reilly", advanceautoparts: "Advance Auto Parts", napaonline: "NAPA", partstech: "PartsTech", silencershop: "Silencer Shop", gunbroker: "GunBroker", primaryarms: "Primary Arms", basspro: "Bass Pro", sigsauer: "SIG Sauer", eotechinc: "EOTech", danieldefense: "Daniel Defense", palmettostatearmory: "Palmetto State Armory", mychart: "MyChart", myhonda: "MyHonda", hondalink: "HondaLink", ezpass: "E-ZPass", e_zpass: "E-ZPass", ppl: "PPL", pplelectric: "PPL Electric", metlife: "MetLife", geico: "GEICO", statefarm: "State Farm", libertymutual: "Liberty Mutual", progressive: "Progressive", turbotax: "TurboTax", hrblock: "H&R Block", freetaxusa: "FreeTaxUSA", idme: "ID.me", "id": "ID.me", github: "GitHub", gitlab: "GitLab", openai: "OpenAI", chatgpt: "ChatGPT", claude: "Claude", netlify: "Netlify", godaddy: "GoDaddy", hulu: "Hulu", espn: "ESPN", nfl: "NFL", nba: "NBA", mlb: "MLB", siriusxm: "SiriusXM", playstation: "PlayStation", xbox: "Xbox", draftkings: "DraftKings", fanduel: "FanDuel", airbnb: "Airbnb", vrbo: "Vrbo", tripadvisor: "Tripadvisor", walmart: "Walmart", amazon: "Amazon", target: "Target", costco: "Costco", netflix: "Netflix", spotify: "Spotify", disneyplus: "Disney+", paramountplus: "Paramount+", peacocktv: "Peacock", primevideo: "Prime Video", microsoft: "Microsoft", live: "Microsoft", outlook: "Outlook", office: "Microsoft 365", google: "Google", gmail: "Gmail", yahoo: "Yahoo", aol: "AOL", dropbox: "Dropbox", adobe: "Adobe", canva: "Canva", shopify: "Shopify", squarespace: "Squarespace", venmo: "Venmo", zelle: "Zelle", sofi: "SoFi", robinhood: "Robinhood", coinbase: "Coinbase", fidelity: "Fidelity", vanguard: "Vanguard", schwab: "Charles Schwab", etrade: "E*TRADE", xfinity: "Xfinity", verizon: "Verizon", comcast: "Comcast", ring: "Ring", adt: "ADT", cvs: "CVS", walgreens: "Walgreens", goodrx: "GoodRx", myfitnesspal: "MyFitnessPal", x: "X", twitter: "X", reddit: "Reddit", pinterest: "Pinterest", snapchat: "Snapchat", discord: "Discord", whatsapp: "WhatsApp", nextdoor: "Nextdoor", indeed: "Indeed", adp: "ADP", paychex: "Paychex", gusto: "Gusto", quickbooks: "QuickBooks", intuit: "Intuit", groupon: "Groupon", ticketmaster: "Ticketmaster", stubhub: "StubHub", uber: "Uber", lyft: "Lyft", delta: "Delta", united: "United", southwest: "Southwest", jetblue: "JetBlue", marriott: "Marriott", hilton: "Hilton", hyatt: "Hyatt", ihg: "IHG", expedia: "Expedia", booking: "Booking.com", kayak: "Kayak", carfax: "Carfax", carvana: "Carvana", kbb: "Kelley Blue Book", sheetz: "Sheetz", wawa: "Wawa", tractorsupply: "Tractor Supply", cabelas: "Cabela's", chewy: "Chewy", etsy: "Etsy", temu: "Temu", shein: "SHEIN", kohls: "Kohl's", macys: "Macy's", nike: "Nike", ulta: "Ulta", sephora: "Sephora", instacart: "Instacart", weis: "Weis", giantfoodstores: "Giant", wegmans: "Wegmans", aldi: "ALDI", starlink: "Starlink", eero: "eero", netgear: "NETGEAR", tplink: "TP-Link", asus: "ASUS", sonos: "Sonos", ecobee: "ecobee", wyze: "Wyze", blink: "Blink", arlo: "Arlo", myq: "myQ" };
  const SLD = /^(co|com|net|org|gov|edu|ac)\.[a-z]{2}$/;
  function regDomain(h) { const p = (h || "").toLowerCase().split(".").filter(Boolean); if (p.length <= 2) return p.join("."); const last2 = p.slice(-2).join("."); return SLD.test(last2) ? p.slice(-3).join(".") : last2; }
  const looksLikeHost = (t) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test((t || "").trim()) || /^https?:\/\//i.test(t || "");
  function brandName(urlOrHost) {
    const h = host(urlOrHost) || String(urlOrHost || "").toLowerCase(), d = regDomain(h), label = d.split(".")[0] || "";
    if (/^\d+$/.test(label) || !label) return h || "Login";
    if (h.endsWith(".gov") && h.includes("pa.gov")) return "PA.gov";
    return BRANDS[label] || BRANDS[label.replace(/-/g, "")] || label.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  }
  const logoDomain = (x) => regDomain(host(x.url) || (looksLikeHost(x.title) ? host(x.title) : ""));
  const pwAv = (x) => { const d = logoDomain(x), L = esc((x.title || "?")[0].toUpperCase()); return d ? `<span class="pw-av logo"><img src="/favicon/${encodeURIComponent(d)}" alt="" loading="lazy" onerror="this.parentNode.classList.remove('logo');this.replaceWith(document.createTextNode('${L}'))"></span>` : `<span class="pw-av">${L}</span>`; };
  async function pwNames() { let n = 0; for (const x of PW.vault.items) if (looksLikeHost(x.title) || !x.title) { const b = brandName(x.url || x.title); if (b && b !== x.title) { x.title = b; n++; } } return n; }

  // Categories: guessed from the site/name on this phone; you can change any one in Edit.
  const PW_CATS = ["Banking & Money", "Shopping", "Email & Accounts", "Social", "Streaming & Media", "Work", "Bills & Utilities", "Auto", "Travel", "Health", "Government & Taxes", "Firearms & Outdoors", "Wi-Fi & Devices", "Other"];
  const PW_RULES = [
    ["Work", /meineke|tekmetric|autovitals|emig|driven|adp|paychex|gusto|indeed|slack|zoom|teams|workday|quickbooks|intuit|xero|bill\.com|autointegrate|silverrock|partstech|worldpac|napa|autozone|advance|oreilly|carquest|mitchell|alldata|identifix|prodemand|groupon|wickedfile|trim|twtracker/],
    ["Firearms & Outdoors", /gun|firearm|ammo|silencer|suppressor|rugged|silencershop|palmetto|psa|brownells|midway|primary ?arms|opticsplanet|eurooptic|gunbroker|sportsman|outdoor|hunting|fishing|range|nra|uspsa|holosun|eotech|vortex|sig ?sauer|sigsauer|glock|kriss|danieldefense|aero ?precision|optics/],
    ["Banking & Money", /bank|chase|wellsfargo|citi|capitalone|amex|americanexpress|discover|venmo|paypal|cash\.app|cashapp|zelle|fidelity|vanguard|schwab|robinhood|etrade|coinbase|sofi|ally|pnc|truist|m&t|mtb\.com|mandtbank|members1st|creditkarma|experian|equifax|transunion|synchrony|barclays|usaa|navyfed|credit ?union|mortgage|loan|plaid|stripe|square|acorns|marcus|lendingclub|affirm|klarna|afterpay|mint|ynab|rocketmoney/],
    ["Streaming & Media", /netflix|hulu|disney|hbo|max\.com|peacock|paramount|youtube|spotify|pandora|siriusxm|audible|kindle|primevideo|appletv|espn|fubo|sling|directv|roku|twitch|crunchyroll|plex|nfl|nba|mlb|dazn|tidal|ticketmaster|stubhub|playstation|xbox|steam|epicgames|nintendo|ea\.com|fanduel|draftkings/],
    ["Social", /facebook|instagram|twitter|x\.com|tiktok|snapchat|linkedin|reddit|pinterest|threads|discord|telegram|whatsapp|nextdoor|tumblr|bereal|youtube\.com\/account/],
    ["Government & Taxes", /\.gov|irs|ssa|socialsecurity|turbotax|hrblock|taxact|freetaxusa|usps|uscis|state\.pa|pa\.gov|mypath|revenue|courts|voter|id\.me|login\.gov|atf|eforms/],
    ["Health", /mychart|patient|health|medical|hospital|clinic|pharmacy|cvs|walgreens|rite ?aid|goodrx|labcorp|quest|upmc|geisinger|wellspan|pennstate ?health|dental|vision|optum|aetna|cigna|humana|bluecross|bcbs|highmark|capital ?blue|unitedhealth|hims|ro\.co|teladoc|fitbit|whoop|myfitnesspal|peloton|strava|oura|gym|planet ?fitness/],
    ["Auto", /honda|toyota|ford|chevy|gm\.com|nissan|hyundai|kia|subaru|tesla|carfax|kbb|carvana|autotrader|cars\.com|penndot|dmv|tolls|ezpass|e-zpass|gasbuddy|sheetz|wawa|shell|exxon|bp\.com|carmax|onstar|myhonda|hondalink/],
    ["Travel", /airbnb|vrbo|booking|expedia|hotels|marriott|hilton|hyatt|ihg|wyndham|choicehotels|delta|united|american ?air|aa\.com|southwest|jetblue|spirit|frontier|alaska ?air|uber|lyft|hertz|enterprise|avis|budget|tripadvisor|kayak|priceline|amtrak|tsa|global ?entry|cruise|carnival|royalcaribbean/],
    ["Bills & Utilities", /t-?mobile|verizon|att\.com|at&t|comcast|xfinity|spectrum|ppl|met-?ed|firstenergy|pplelectric|ugi|columbia ?gas|water|sewer|electric|energy|gas company|waste|republic|insurance|geico|progressive|statefarm|allstate|libertymutual|nationwide|erie|travelers|lemonade|ring\.com|adt|simplisafe|vivint|starlink/],
    ["Wi-Fi & Devices", /wi-?fi|router|netgear|eero|orbi|tp-?link|asus|linksys|camera|printer|hp\.com|epson|canon|sonos|alexa|echo|smartthings|nest|ecobee|govee|tesla ?app|myq|chamberlain|blink|wyze|arlo|192\.168|10\.0\./],
    ["Email & Accounts", /google|gmail|outlook|hotmail|live\.com|microsoft|yahoo|aol|icloud|appleid|apple\.com|proton|zoho|dropbox|onedrive|box\.com|adobe|github|gitlab|netlify|anthropic|claude|openai|chatgpt|1password|lastpass|bitwarden|godaddy|namecheap|squarespace|wix|shopify|canva/],
    ["Shopping", /amazon|walmart|target|costco|samsclub|ebay|etsy|bestbuy|homedepot|lowes|wayfair|shein|temu|aliexpress|kohls|macys|nordstrom|nike|adidas|ulta|sephora|chewy|instacart|doordash|ubereats|grubhub|kroger|giant|weis|wegmans|aldi|shop|store|apple\.com\/shop|qvc|zappos|oldnavy|gap\.com|carhartt|tractorsupply|cabelas|basspro|scheels/],
  ];
  const pwCatGuess = (x) => { const t = [x.title, x.url, host(x.url), x.notes].join(" ").toLowerCase(); return (PW_RULES.find(([, re]) => re.test(t)) || ["Other"])[0]; };
  async function pwAutoCats(force) { let n = 0; for (const x of PW.vault.items) if (!x.cat) { x.cat = pwCatGuess(x); n++; } if (n || force) await pwPersist().catch((e) => toast(e.message)); return n; }
  const newPwId = () => b64e(crypto.getRandomValues(new Uint8Array(9))).replace(/[+/=]/g, "x");

  // ---------- Date helpers ----------
  const dkey = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const dAdd = (d, n) => { const t = new Date(d + "T12:00:00"); t.setDate(t.getDate() + n); return dkey(t); };
  const clk = (t) => { if (!t) return "All day"; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

  // ---------- Documents: ID cards & papers, encrypted with the Passwords master password ----------
  const DOC_TYPES = [["dl", "Driver’s License", "id"], ["ccw", "Concealed Carry Permit", "shield"], ["mmj", "Medical Marijuana Card", "leaf"], ["auto", "Vehicle Insurance", "car"], ["ssn", "Social Security Card", "id"], ["passport", "Passport", "globe"], ["health", "Health Insurance", "plus"], ["reg", "Vehicle Registration", "car"], ["other", "Other", "doc"]];
  const DOCST = { view: {}, urls: {}, up: false };
  const dt = (k) => DOC_TYPES.find(([x]) => x === k) || DOC_TYPES[DOC_TYPES.length - 1];
  const docList = () => (PW.vault.docs = PW.vault.docs || []);
  async function encBytes(u8) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, PW.key, u8)); const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out; }
  async function decBytes(u8) { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.slice(0, 12) }, PW.key, u8.slice(12))); }
  async function docFileUrl(f) {
    if (DOCST.urls[f.fid]) return DOCST.urls[f.fid];
    const r = await fetch("/api/pw/file/" + f.fid, { headers: { authorization: "Bearer " + token } });
    if (!r.ok) throw new Error("Couldn’t load file");
    const u = URL.createObjectURL(new Blob([await decBytes(new Uint8Array(await r.arrayBuffer()))], { type: f.mime || "image/jpeg" }));
    return (DOCST.urls[f.fid] = u);
  }
  function docExp(d) {
    if (!d.expires) return "";
    const days = Math.round((new Date(d.expires + "T12:00:00") - new Date(todayKey() + "T12:00:00")) / 864e5);
    const when = new Date(d.expires + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    if (days < 0) return `<span class="pill bad">Expired ${when}</span>`;
    if (days <= 60) return `<span class="pill warn">Expires in ${days} day${days === 1 ? "" : "s"}</span>`;
    return `<span class="pill">Expires ${when}</span>`;
  }
  function pDocs() {
    const lockBtn = PW.key ? `<button class="btn ghost sm" data-act="pw-lock">Lock</button>` : "";
    const head = top("Documents", PW.key ? `<button class="btn ghost sm" data-act="doc-new">+ Add</button>` : "").replace('<div style="flex:1"></div>', `<div style="flex:1"></div>${lockBtn}<span style="width:8px"></span>`);
    if (!PW.key) return pKeys().replace(/^[\s\S]*?(<div class="lux pw-lockcard")/, head + "$1").replace("Enter your master password.", "Documents are encrypted with your Passwords master password.");
    const L = docList().slice().sort((a, b) => DOC_TYPES.findIndex(([k]) => k === a.type) - DOC_TYPES.findIndex(([k]) => k === b.type));
    setTimeout(docThumbs, 0);
    return head + (L.length ? `<div class="doc-g">${L.map((d, i) => `<button class="doc-c" data-act="doc-open" data-id="${d.id}" style="--d:${i * 50}ms">
        <span class="doc-img" data-thumb="${d.files?.[0]?.mime?.startsWith("image") ? d.files[0].fid : ""}">${svg(dt(d.type)[2])}</span>
        <b>${esc(d.name || dt(d.type)[1])}</b>${docExp(d) || `<small>${d.files?.length ? d.files.length + " file" + (d.files.length > 1 ? "s" : "") : "No scans yet"}</small>`}</button>`).join("")}</div>`
      : `<div class="empty">No documents yet.<br><button class="btn" data-act="doc-new" style="margin-top:12px">Add your first</button></div>`)
      + `<div class="sub" style="text-align:center;margin-top:16px">Encrypted on this phone · locks with Passwords</div>`;
  }
  async function docThumbs() {
    for (const el of document.querySelectorAll(".doc-img[data-thumb]:not([data-done])")) {
      el.dataset.done = 1; const fid = el.dataset.thumb; if (!fid) continue;
      const d = docList().find((x) => x.files?.[0]?.fid === fid);
      try { const u = await docFileUrl(d.files[0]); el.innerHTML = `<img src="${u}" alt="">`; } catch (_) {}
    }
  }
  function docOpen(id) {
    const d = docList().find((x) => x.id === id); if (!d) return;
    const show = DOCST.view[id];
    const row = (k, v, f, mask) => v ? `<div class="pw-row"><div class="grow"><div class="lbl">${k}</div><div class="pw-v ${mask ? "mono" : ""}">${mask && !show ? "•••• " + esc(String(v).slice(-4)) : esc(v)}</div></div>${mask ? `<button class="btn ghost sm" data-act="doc-show" data-id="${id}">${show ? "Hide" : "Show"}</button>` : ""}<button class="btn ghost sm" data-act="doc-copy" data-id="${id}" data-f="${f}">Copy</button></div>` : "";
    sheet(`<div class="cal-dh"><span class="pw-av">${svg(dt(d.type)[2])}</span><div><h2 style="margin:0">${esc(d.name || dt(d.type)[1])}</h2><div class="sub">${esc(dt(d.type)[1])}</div></div></div>
      <div class="doc-files">${(d.files || []).map((f, n) => `<button class="doc-f" data-act="doc-file" data-id="${id}|${n}"><span class="doc-fi" data-fid="${f.fid}">${f.mime === "application/pdf" ? "PDF" : "…"}</span><small>${esc(f.side || "")}</small></button>`).join("")}
        <label class="doc-f add">${DOCST.up ? "<span>Uploading…</span>" : `<span>+</span><small>Photo / PDF</small>`}<input type="file" accept="image/*,application/pdf" multiple data-docupload="${id}" hidden></label></div>
      ${row("Number", d.number, "number", true)}${row("Name on document", d.holder, "holder")}${row("Issued by", d.issuer, "issuer")}
      ${d.issued ? `<div class="gv-kv"><span>Issued</span><b>${esc(d.issued)}</b></div>` : ""}${d.expires ? `<div class="gv-kv"><span>Expires</span><b>${esc(d.expires)}</b></div>` : ""}
      ${d.notes ? `<div class="gv-notes" style="margin-top:12px">${esc(d.notes)}</div>` : ""}
      <div class="actions"><button type="button" class="btn danger" data-act="doc-del" data-id="${id}">Delete</button><span class="sp"></span><button class="btn ghost" data-act="close">Close</button><button class="btn" data-act="doc-edit" data-id="${id}">Edit</button></div>`);
    document.querySelectorAll(".doc-fi[data-fid]").forEach(async (el) => { const f = d.files.find((x) => x.fid === el.dataset.fid); if (f.mime === "application/pdf") return; try { el.innerHTML = `<img src="${await docFileUrl(f)}" alt="">`; } catch (_) { el.textContent = "!"; } });
  }
  function docForm(d = {}) {
    DOCST.pending = [];
    sheet(`<h2>${d.id ? "Edit" : "Add"} document</h2><form data-form="doc-save" data-id="${d.id || ""}">
      ${d.id ? "" : `<label class="doc-scan"><input type="file" accept="image/*,application/pdf" multiple data-docscan hidden>
        <span class="doc-scan-i">${svg("scan")}</span><span><b>Scan or upload</b><small>Front & back photos or a PDF — I’ll read it and fill everything in</small></span></label>
        <div class="doc-pend"></div><div class="doc-status"></div>`}
      <label>Type</label><select name="type">${DOC_TYPES.map(([k, n]) => `<option value="${k}" ${(d.type || "dl") === k ? "selected" : ""}>${n}</option>`).join("")}</select>
      <label>Label</label><input name="name" value="${esc(d.name || "")}" placeholder="e.g. PA Driver’s License">
      <label>Number</label><input name="number" value="${esc(d.number || "")}" autocomplete="off" autocapitalize="characters" class="mono">
      <label>Name on document</label><input name="holder" value="${esc(d.holder || "")}">
      <label>Issued by</label><input name="issuer" value="${esc(d.issuer || "")}" placeholder="e.g. PennDOT, Cumberland County Sheriff, Progressive">
      <div class="cal-2"><div><label>Issued</label><input type="date" name="issued" value="${esc(d.issued || "")}"></div><div><label>Expires</label><input type="date" name="expires" value="${esc(d.expires || "")}"></div></div>
      <label class="doc-chk"><input type="checkbox" name="remind" ${d.id ? "" : "checked"}> Add a renewal task to Personal To-Do, with a reminder 30 days before it expires</label>
      <label>Notes</label><textarea name="notes">${esc(d.notes || "")}</textarea>
      <div class="actions"><span class="sp"></span><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn">Save</button></div></form>`);
  }
  // Prepare a picked file: an encrypted-ready copy for storage, plus a lighter copy for reading.
  async function docPrep(f) {
    const pdf = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
    if (pdf) { const bytes = new Uint8Array(await f.arrayBuffer()); return { bytes, mime: "application/pdf", preview: "", ai: { mime: "application/pdf", data: b64e(bytes) } }; }
    const { im, u } = await loadImage(f);
    const draw = (max, q) => { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); return toBlob(c, q); };
    const full = new Uint8Array(await (await draw(2200, 0.86)).arrayBuffer()), small = await draw(1568, 0.85);
    URL.revokeObjectURL(u);
    return { bytes: full, mime: "image/jpeg", preview: URL.createObjectURL(small), ai: { mime: "image/jpeg", data: b64e(new Uint8Array(await small.arrayBuffer())) } };
  }
  async function docScan(list) {
    const F = document.querySelector('form[data-form="doc-save"]'); if (!F) return;
    const st = F.querySelector(".doc-status"), pend = F.querySelector(".doc-pend");
    st.innerHTML = `<span class="spin"></span> Preparing…`;
    try {
      for (const f of [...list]) DOCST.pending.push(await docPrep(f));
      pend.innerHTML = DOCST.pending.map((p, i) => `<span class="doc-fi">${p.preview ? `<img src="${p.preview}" alt="">` : "PDF"}<small>${["Front", "Back"][i] || "Page " + (i + 1)}</small></span>`).join("");
      st.innerHTML = `<span class="spin"></span> Reading your document…`;
      const res = await fetch("/docscan", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ files: DOCST.pending.slice(0, 3).map((p) => p.ai) }) });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((r.error || "Couldn’t read it") + (r.why ? ` (${r.why})` : ""));
      const set = (n, v) => { if (v && F[n] && !F[n].value) F[n].value = v; };
      if (r.type) F.type.value = r.type;
      ["name", "number", "holder", "issuer", "issued", "expires", "notes"].forEach((n) => set(n, r[n]));
      F.querySelectorAll("input,select,textarea").forEach((x) => { if (x.value && ["type", "name", "number", "holder", "issuer", "issued", "expires", "notes"].includes(x.name)) x.classList.add("filled"); });
      st.innerHTML = `<span class="ok">✓</span> Filled in from your scan — give it a quick check.`;
    } catch (e) { st.innerHTML = `<span class="bad">!</span> <span>${esc(e.message || "Couldn’t read it")}. Fill it in by hand — the scan will still be saved.</span>`; }
  }
  async function docUploadPrepared(list) {
    const out = [];
    for (const p of list) {
      const r = await fetch("/api/pw/file", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/octet-stream" }, body: await encBytes(p.bytes) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Upload failed");
      out.push({ fid: d.id, mime: p.mime, side: p.mime === "application/pdf" ? "PDF" : ["Front", "Back"][out.length] || "Photo" });
    }
    return out;
  }
  async function docUploadFiles(list) {
    const out = [];
    for (const f of [...list]) {
      const pdf = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
      let bytes, mime = "application/pdf";
      if (pdf) bytes = new Uint8Array(await f.arrayBuffer());
      else { const { im, u } = await loadImage(f); const k = Math.min(1, 2200 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); bytes = new Uint8Array(await (await toBlob(c, 0.86)).arrayBuffer()); mime = "image/jpeg"; }
      const r = await fetch("/api/pw/file", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/octet-stream" }, body: await encBytes(bytes) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Upload failed");
      out.push({ fid: d.id, mime, side: ["Front", "Back"][out.length] || (pdf ? "PDF" : "Photo") });
    }
    return out;
  }
  async function docSubmit(f) {
    const fd = new FormData(f), id = f.dataset.id, L = docList(), old = L.find((x) => x.id === id) || {};
    const d = { ...old, id: id || newPwId(), type: fd.get("type"), name: String(fd.get("name") || "").trim(), number: String(fd.get("number") || "").trim(), holder: String(fd.get("holder") || "").trim(), issuer: String(fd.get("issuer") || "").trim(), issued: fd.get("issued") || "", expires: fd.get("expires") || "", notes: String(fd.get("notes") || ""), files: old.files || [] };
    if (DOCST.pending?.length) { DOCST.up = true; toast("Encrypting & saving…"); try { d.files = [...d.files, ...(await docUploadPrepared(DOCST.pending))]; } finally { DOCST.up = false; DOCST.pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)); DOCST.pending = []; } }
    const i = L.findIndex((x) => x.id === d.id); i >= 0 ? (L[i] = d) : L.push(d);
    await pwPersist();
    if (fd.get("remind") && d.expires) {
      const t = new Date(d.expires + "T12:00:00"); t.setDate(t.getDate() - 30); const when = dkey(t) < todayKey() ? todayKey() : dkey(t);
      const nm = d.name || dt(d.type)[1];
      await save("work", { text: `Renew ${nm}`, cat: "personal", section: "", due: when, time: "", priority: "normal", remind: true, rems: [0], notes: `${nm} expires ${d.expires}.` }).catch(() => {});
    }
    closeSheet(); render(); toast("Saved");
  }
  document.addEventListener("change", async (e) => {
    const id = e.target.dataset.pkcar; if (!id) return;
    const p = D.pkgs.find((x) => x.id === id); if (!p) return;
    try { await save("pkgs", { ...p, carrier: e.target.value }); toast(`Switched to ${CARRIER[e.target.value]} · rechecking`); api("pkgs/check", { method: "POST" }).then((r) => { if (r.pkgs) { D.pkgs = r.pkgs; render(); } }).catch(() => {}); } catch (x) { toast(x.message); }
  });
  document.addEventListener("change", (e) => { if (e.target.matches("input[data-docscan]")) { const l = [...e.target.files]; e.target.value = ""; if (l.length) docScan(l); } });
  document.addEventListener("change", async (e) => {
    if (!e.target.matches("input[data-docupload]")) return;
    const id = e.target.dataset.docupload, list = e.target.files; e.target.value = "";
    const d = docList().find((x) => x.id === id); if (!d || !list.length) return;
    DOCST.up = true; docOpen(id);
    try { d.files = [...(d.files || []), ...(await docUploadFiles(list))]; await pwPersist(); toast("Added"); } catch (x) { toast(x.message); }
    DOCST.up = false; docOpen(id); render();
  });
  async function docViewFile(id, n) {
    const d = docList().find((x) => x.id === id), f = d?.files?.[n]; if (!f) return;
    let u; try { u = await docFileUrl(f); } catch (x) { return toast(x.message); }
    if (f.mime === "application/pdf") { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.download = (d.name || dt(d.type)[1]) + ".pdf"; a.click(); return; }
    const v = document.createElement("div"); v.className = "pv-view"; v.id = "docview";
    v.innerHTML = `<img src="${u}" alt=""><div class="pv-bar"><span>${esc(d.name || dt(d.type)[1])} · ${esc(f.side || "")}</span></div><div class="pv-tools"><button data-dv="del" class="bad">Remove</button></div><button class="pv-x" data-dv="close">×</button>`;
    v.addEventListener("click", async (e) => { const a = e.target.closest("[data-dv]")?.dataset.dv; if (a === "close" || e.target === v) v.remove(); if (a === "del" && confirmDel()) { d.files.splice(n, 1); await pwPersist(); fetch("/api/pw/file/" + f.fid, { method: "DELETE", headers: { authorization: "Bearer " + token } }); v.remove(); docOpen(id); } });
    document.body.appendChild(v);
  }

  // ---------- Bottom sheet ----------
  function sheet(html) {
    closeSheet();
    const m = document.createElement("div");
    m.className = "modal"; m.id = "modal";
    m.innerHTML = `<div class="sheet">${html}</div>`;
    m.addEventListener("click", (e) => { if (e.target === m) closeSheet(); });
    document.body.appendChild(m);
    bindForms(m);
  }
  const closeSheet = () => document.getElementById("modal")?.remove();

  // ---------- Events ----------
  document.addEventListener("click", async (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { location.hash = go.dataset.go; return; }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    const find = (col) => D[col].find((x) => x.id === id);
    try {
      switch (act) {
        case "close": closeSheet(); break;
        case "wk-cat": WK.cat = id; WK.sec = ""; render(); break;
        case "tl-cat": WK.cat = id; WK.sec = ""; break;
        case "pkg-open": ui.open[id] = !ui.open[id]; render(); break;
        case "tx-all": ui.txAll = !ui.txAll; render(); break;
        case "money-edit": ui.moneyEdit = !ui.moneyEdit; render(); break;
        case "acct-hide": hiddenAccts.has(id) ? hiddenAccts.delete(id) : hiddenAccts.add(id); saveHidden(); render(); break;
        case "money-refresh": { if (money?.syncing) break; money = { ...(money || {}), syncing: true }; render();
          try { money = await api("money?sync=1"); toast(money.syncFailed ? "Bank sync didn’t finish — showing last data" : money.syncErrors?.length ? `${money.syncErrors.length} bank(s) need attention` : "Banks synced"); } catch (_) { money = { ready: false, why: "Couldn’t load" }; } render(); break; }
        case "pkg-check": {
          el.disabled = true; el.textContent = "Checking…";
          const r = await api("pkgs/check", { method: "POST" });
          if (r.pkgs) D.pkgs = r.pkgs;
          render(); toast(!r.ready ? "Tracking key isn’t set yet" : r.limited ? "Parcel is busy — try again in a bit" : r.cached ? `Up to date · checked ${ago(r.lastRead)}` : `Checked ${r.updated} package${r.updated === 1 ? "" : "s"}`);
          break;
        }
        case "pkg-del": if (confirmDel()) await remove("pkgs", id); break;
        case "push-on": pushOn(); break;
        case "more": e.preventDefault(); moreSheet(); break;
        case "wk-sec": WK.sec = WK.sec === id ? "" : id; render(); break;
        case "wk-secs": wkSecsSheet(); break;
        case "wk-showdone": WK.showDone = !WK.showDone; render(); break;
        case "wk-toggle": { const t = D.work.find((x) => x.id === id); await save("work", { ...t, done: !t.done }); break; }
        case "wk-edit": wkForm(D.work.find((x) => x.id === id)); break;
        case "wk-bell": { const t = D.work.find((x) => x.id === id); if (!t.due || !t.remind) { wkForm({ ...t, remind: true, due: t.due || todayKey() }); break; } await save("work", { ...t, remind: false }); toast("Reminder off"); break; }
        case "wk-del": if (confirmDel()) { await remove("work", id); closeSheet(); } break;
        case "wsec-ren": { const x = D.wsec.find((y) => y.id === id), n = (prompt("Rename list", x.name) || "").trim(); if (!n || n === x.name) break; for (const t of D.work.filter((t) => t.section === x.name && catOf(t) === catOf(x))) await save("work", { ...t, section: n }); await save("wsec", { ...x, name: n }); if (WK.sec === x.name) WK.sec = n; wkSecsSheet(); break; }
        case "wsec-del": { const x = D.wsec.find((y) => y.id === id); if (!confirm(`Delete “${x.name}”? Its tasks stay, just without a list.`)) break; for (const t of D.work.filter((t) => t.section === x.name && catOf(t) === catOf(x))) await save("work", { ...t, section: "" }); await remove("wsec", id); if (WK.sec === x.name) WK.sec = ""; wkSecsSheet(); break; }
        case "wsec-up": { const l = wSecs(), i = l.findIndex((y) => y.id === id); if (i > 0) { const a2 = l[i - 1], b2 = l[i]; const oa = a2.order, ob = b2.order === oa ? oa + 1 : b2.order; await save("wsec", { ...a2, order: ob }); await save("wsec", { ...b2, order: oa }); } wkSecsSheet(); break; }
        case "tl": e.preventDefault(); location.hash = id; break;
        case "close-more": closeSheet(); break;
        case "pw-lock": pwLock(); break;
        case "fid-unlock": await fidUnlock(); break;
        case "fid-on": closeSheet(); try { await fidEnable(); } catch (x) { if (!/NotAllowed|cancel/i.test(x.name + x.message)) toast(x.message || "Face ID didn’t turn on"); } render(); break;
        case "fid-off": localStorage.removeItem(FID_KEY); toast("Face ID unlock is off"); render(); break;
        case "doc-new": docForm(); break;
        case "doc-open": docOpen(id); break;
        case "doc-edit": docForm(docList().find((x) => x.id === id)); break;
        case "doc-show": DOCST.view[id] = !DOCST.view[id]; docOpen(id); break;
        case "doc-copy": { const d = docList().find((x) => x.id === id); if (d) pwCopy(d[el.dataset.f] || ""); break; }
        case "doc-file": { const [i, n] = id.split("|"); docViewFile(i, +n); break; }
        case "doc-del": if (confirmDel()) { const d = docList().find((x) => x.id === id); PW.vault.docs = docList().filter((x) => x.id !== id); await pwPersist(); (d?.files || []).forEach((f) => fetch("/api/pw/file/" + f.fid, { method: "DELETE", headers: { authorization: "Bearer " + token } })); closeSheet(); render(); toast("Deleted"); } break;
        case "pw-cat": PW.cat = PW.cat === id ? "" : id; render(); break;
        case "pw-new": pwForm(); break;
        case "pw-open": pwOpen(pwItem(id)); break;
        case "pw-edit": pwForm(pwItem(id)); break;
        case "pw-reveal": PW.reveal[id] = !PW.reveal[id]; pwOpen(pwItem(id)); break;
        case "pw-copy": { const x = pwItem(id); if (x) pwCopy(x[el.dataset.f] || ""); break; }
        case "pw-gen": { const i = el.closest("form").querySelector("[name=pass]"); i.value = pwGen(); break; }
        case "pw-del": if (confirmDel()) { PW.vault.items = PW.vault.items.filter((x) => x.id !== id); await pwPersist(); closeSheet(); render(); toast("Deleted"); } break;
        case "pw-change": sheet(`<h2>New master password</h2><form data-form="pw-newmaster"><input name="m" type="password" autocomplete="off" placeholder="New master password" required><input name="m2" type="password" autocomplete="off" placeholder="Type it again" required style="margin-top:8px"><div class="actions"><span class="sp"></span><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn">Change</button></div></form>`); break;
      }
    } catch (x) { if (x.message !== "signin") toast(x.message); }
  });
  // A native confirm() would block the page; a second tap within 3 seconds confirms instead.
  let armed = 0;
  function confirmDel() { if (Date.now() - armed < 3000) { armed = 0; return true; } armed = Date.now(); toast("Tap Delete again to confirm"); return false; }

  function bindForms(root) {
    root.querySelectorAll("form[data-form]").forEach((f) => (f.onsubmit = (e) => { e.preventDefault(); submit(f); }));
  }
  new MutationObserver(() => bindForms($app)).observe($app, { childList: true });
  document.addEventListener("input", (e) => {
    if (e.target.name === "tracking" && e.target.closest('[data-form="pkg-add"]')) {
      const t = e.target.value.replace(/\s+/g, "").toUpperCase(), cg = document.getElementById("cg");
      const g = guessCarrier(t), sel = e.target.form.querySelector("[name=carrier]"), c = sel && sel.value ? CARRIER[sel.value] : `Looks like ${CARRIER[g]}${g === "amazon" ? " (track in the Amazon app)" : ""} — change it if that’s wrong`;
      if (cg) cg.textContent = t ? c : "";
      const more = e.target.form.querySelector(".pk-add2"); if (more) more.hidden = !t;
    }
  });

  async function submit(f) {
    const v = Object.fromEntries(new FormData(f).entries()), id = f.dataset.id || undefined;
    const btn = f.querySelector("button:not([type=button])");
    if (btn) btn.disabled = true;
    try {
      switch (f.dataset.form) {
        case "doc-save": await docSubmit(f); break;
        case "pw-create": case "pw-unlock": case "pw-save": case "pw-newmaster": await pwSubmit(f, v); break;
        case "wk-add": await save("work", { text: v.text, cat: WK.cat, section: v.section || WK.sec || "", due: v.due, priority: v.hi ? "high" : "normal", remind: false, rems: [0] }); break;
        case "wk-save": { const fd = new FormData(f), t = f.dataset.id ? D.work.find((x) => x.id === f.dataset.id) : {}; const remind = !!v.remind && !!v.due; await save("work", { ...t, text: v.text, cat: v.cat, section: v.section === "__new" ? "" : v.section, due: v.due, time: v.time, priority: v.priority, remind, rems: fd.getAll("rem").map(Number).length ? fd.getAll("rem").map(Number) : [0], notes: v.notes }); closeSheet();
          if (remind && typeof Notification !== "undefined" && Notification.permission !== "granted") toast("Turn on push notifications at the top of To-Do"); else if (remind) toast("Reminder set"); break; }
        case "wsec-add": await save("wsec", { name: v.name.trim(), cat: WK.cat, order: Date.now() }); wkSecsSheet(); break;
        case "pkg-add": await save("pkgs", { tracking: v.tracking, label: v.label, from: v.from, carrier: v.carrier || "" }); toast(`Tracking with ${CARRIER[D.pkgs[D.pkgs.length - 1]?.carrier] || "carrier"}`); break;
      }
    } catch (x) { if (x.message !== "signin") toast(x.message); }
    finally { if (btn) btn.disabled = false; }
  }

  // ---------- Auto-update: when a new version is live, reload on its own ----------
  // Checks every minute and whenever Life comes back to the foreground. Waits while a sheet is open or you're typing.
  const myVer = (document.querySelector('script[src*="app.js"]')?.getAttribute("src").match(/v=(\d+)/) || [])[1];
  let pendingVer = null;
  async function checkVersion() {
    try {
      const html = await (await fetch("/?_=" + Date.now(), { cache: "no-store" })).text();
      const v = (html.match(/app\.js\?v=(\d+)/) || [])[1];
      if (v && myVer && v !== myVer) pendingVer = v;
    } catch (_) {}
    applyUpdate();
  }
  function applyUpdate() {
    if (!pendingVer) return;
    const busy = document.getElementById("modal") || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    if (busy) return;
    try { sessionStorage.setItem("life.updated", "1"); } catch (_) {}
    location.reload();
  }
  setInterval(checkVersion, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
  document.addEventListener("focusout", () => setTimeout(applyUpdate, 300));
  try { if (sessionStorage.getItem("life.updated")) { sessionStorage.removeItem("life.updated"); setTimeout(() => toast("Life updated"), 900); } } catch (_) {}

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.open) location.hash = e.data.open; });
  if (/^#k=/.test(location.hash)) history.replaceState(null, "", location.pathname);
  boot();
})();
