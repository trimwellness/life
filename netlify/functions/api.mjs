// Life API. Everything except /api/login needs the device token handed out by the private link.
import { store, COLS, env, json, clip, num, newId, readPrefix, makeToken, signedIn, same } from "../lib/common.mjs";
import { pushReady, hashOf, sendPush } from "../lib/push.mjs";
import { moneyData } from "../lib/feeds.mjs";
import { widgetFeed } from "../lib/widget.mjs";
import { passwords } from "../lib/passwords.mjs";
import { parcelReady, checkPackages, guessCarrier, clean, sweepDelivered, CODE } from "../lib/parcel.mjs";

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// What each collection keeps; anything else sent is dropped.
const CLEAN = {
  work: (b, old = {}) => ({ text: clip(b.text, 300), cat: b.cat === "personal" ? "personal" : "work", section: clip(b.section, 40), due: /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : "", time: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || "") ? b.time : "", priority: b.priority === "high" ? "high" : "normal", remind: !!b.remind, rems: Array.isArray(b.rems) ? [...new Set(b.rems.map(Number).filter((x) => [0, 15, 30, 60, 120, 1440, 2880, 10080].includes(x)))] : [0], notes: clip(b.notes, 1500), done: !!b.done, doneAt: b.done ? old.doneAt || Date.now() : null, createdAt: old.createdAt || Date.now() }),
  wsec: (b, old = {}) => ({ name: clip(b.name, 40) || "List", cat: b.cat === "personal" ? "personal" : "work", order: Number.isFinite(+b.order) ? +b.order : old.order || Date.now() }),
  pkgs: (b, old = {}) => {
    const tracking = clean(b.tracking).slice(0, 40);
    const carrier = b.carrier === "amazon" || CODE[b.carrier] ? b.carrier : guessCarrier(tracking);
    // A new number or a carrier change starts tracking over (re-added to Parcel under the right carrier).
    const keep = tracking === clean(old.tracking) && carrier === old.carrier ? old : old.createdAt ? { createdAt: old.createdAt } : {};
    return { ...keep, tracking, carrier, label: clip(b.label, 120), from: clip(b.from, 120), archived: !!b.archived, ...(keep.createdAt ? {} : { createdAt: Date.now() }) };
  },
};

// One-time move to the single To-Do: old Meineke sections become Work lists, old personal to-dos go into a Personal list.
async function migrate(s) {
  if (await s.get("meta/todo-v2", { type: "json" })) return;
  for (const x of await readPrefix(s, "wsec/")) if (!x.cat) { const { id, ...d } = x; await s.setJSON("wsec/" + id, { ...d, cat: "work" }); }
  for (const x of await readPrefix(s, "work/")) if (!x.cat) { const { id, ...d } = x; await s.setJSON("work/" + id, { ...d, cat: "work" }); }
  const old = (await readPrefix(s, "todo/")).filter((t) => !t.done);
  if (old.length) {
    await s.setJSON("wsec/" + newId(), { name: "To-Do", cat: "personal", order: 1 });
    for (const t of old) await s.setJSON("work/" + newId(), CLEAN.work({ text: t.text, due: t.due, notes: t.notes, cat: "personal", section: "To-Do", rems: [0] }));
  }
  await s.setJSON("meta/todo-v2", { at: Date.now(), moved: old.length });
}

async function login(req, s) {
  const want = env("LIFE_PIN");
  if (!want) return json({ error: "LIFE_PIN isn’t set on the Netlify project yet." }, 503);
  const lock = (await s.get("meta/login", { type: "json" })) || { fails: 0, until: 0 };
  if (lock.until > Date.now()) return json({ error: `Too many wrong PINs. Try again in ${Math.ceil((lock.until - Date.now()) / 60000)} min.` }, 429);
  const b = await req.json().catch(() => ({}));
  if (!same(String(b.pin || "").trim(), want)) {
    // 5 wrong tries locks sign-in for an hour, so a 4-digit PIN can't be guessed by brute force.
    const fails = (lock.fails || 0) + 1;
    await s.setJSON("meta/login", fails >= 5 ? { fails: 0, until: Date.now() + 60 * 60e3 } : { fails, until: 0 });
    return json({ error: fails >= 5 ? "Too many wrong PINs. Locked for 1 hour." : `Wrong PIN · ${5 - fails} tr${5 - fails === 1 ? "y" : "ies"} left` }, 401);
  }
  await s.setJSON("meta/login", { fails: 0, until: 0 });
  return json({ token: await makeToken() });
}

export default async (req) => {
  const s = store();
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const m = req.method;

  if (parts[0] === "login" && m === "POST") return login(req, s);
  // The home-screen widget can't hold a login, so it gets its own feed: tasks and packages only, plus ticking a task done.
  if (parts[0] === "widget" && m === "GET" && !parts[1]) return json(await widgetFeed(s));
  if (parts[0] === "widget" && parts[1] === "done" && m === "POST") {
    if (!ID_RE.test(parts[2] || "")) return json({ error: "Not found" }, 404);
    const t = await s.get("work/" + parts[2], { type: "json" });
    if (!t) return json({ error: "Not found" }, 404);
    await s.setJSON("work/" + parts[2], { ...t, done: true, doneAt: Date.now() });
    return json(await widgetFeed(s));
  }
  if (!(await signedIn(req))) return json({ error: "signin" }, 401);

  try {
    if (parts[0] === "all" && m === "GET") {
      await migrate(s);
      await sweepDelivered(s).catch(() => {});
      if (!(await s.get("meta/carrier-v2", { type: "json" }))) {
        // One-time: re-sort packages that were guessed as USPS but are really China Post / Cainiao / Yanwen etc.
        for (const p of await readPrefix(s, "pkgs/")) {
          const g = guessCarrier(p.tracking);
          if (!p.delivered && p.carrier === "usps" && g !== "usps" && g !== "intl" && CODE[g]) { const { id, ...d } = p; await s.setJSON("pkgs/" + id, CLEAN.pkgs({ ...d, carrier: g }, d)); }
        }
        await s.setJSON("meta/carrier-v2", { at: Date.now() });
      }
      const out = {};
      for (const c of COLS) out[c] = await readPrefix(s, c + "/");
      out.status = { parcel: parcelReady(), push: pushReady(), finance: !!env("FINANCE_PIN") };
      return json(out);
    }

    if (parts[0] === "c" && COLS.includes(parts[1])) {
      const col = parts[1];
      if (m === "POST" && !parts[2]) {
        const b = await req.json().catch(() => ({}));
        const id = newId(), doc = CLEAN[col](b);
        if (col === "pkgs" && !doc.tracking) return json({ error: "Tracking number needed" }, 400);
        await s.setJSON(`${col}/${id}`, doc);
        if (col === "pkgs" && parcelReady()) await checkPackages(s, { read: false }).catch((e) => console.error(e));
        const saved = await s.get(`${col}/${id}`, { type: "json" });
        return json({ id, ...saved });
      }
      const id = parts[2];
      if (!ID_RE.test(id || "")) return json({ error: "bad id" }, 400);
      const key = `${col}/${id}`;
      if (m === "PUT") {
        const b = await req.json().catch(() => ({}));
        const old = (await s.get(key, { type: "json" })) || {};
        const doc = CLEAN[col](b, old);
        await s.setJSON(key, doc);
        return json({ id, ...doc });
      }
      if (m === "DELETE") { await s.delete(key); return json({ ok: true }); }
    }

    if (parts[0] === "money") return json(await moneyData(s, 60, { sync: !!new URL(req.url).searchParams.get("sync") }));
    if (parts[0] === "pw") return passwords(req, s, parts.slice(1));

    if (parts[0] === "pkgs" && parts[1] === "check" && m === "POST") {
      const r = await checkPackages(s, { manual: true });
      return json({ ...r, pkgs: await readPrefix(s, "pkgs/") });
    }

    if (parts[0] === "push") {
      const pub = pushReady();
      if (parts[1] === "key") return json({ key: pub });
      if (!pub) return json({ error: "Push keys aren’t set" }, 503);
      if (parts[1] === "sub" && m === "POST") {
        const b = await req.json().catch(() => ({}));
        if (!b.sub || !b.sub.endpoint) return json({ error: "no subscription" }, 400);
        await s.setJSON("push/" + (await hashOf(b.sub.endpoint)), { sub: b.sub, device: clip(b.device, 80), at: Date.now() });
        return json({ ok: true });
      }
      if (parts[1] === "test" && m === "POST") return json(await sendPush(s, { title: "Notifications Enabled", body: "To-Do reminders and tracking updates will appear on this device.", tag: "test", url: "/#todo" }));
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String(e.message || e).slice(0, 300) }, 500);
  }
};

export const config = { path: "/api/*" };
