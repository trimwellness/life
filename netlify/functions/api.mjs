// Life API. Everything except /api/login needs the device token handed out by the private link.
import { store, COLS, env, json, clip, num, newId, readPrefix, makeToken, signedIn, same } from "../lib/common.mjs";
import { pushReady, hashOf, sendPush } from "../lib/push.mjs";
import { trimData, moneyData } from "../lib/feeds.mjs";
import { vault } from "../lib/vault.mjs";
import { gunvault } from "../lib/gunvault.mjs";
import { cleanEvent } from "../lib/calendar.mjs";
import { passwords } from "../lib/passwords.mjs";
import { homeTodos, homeSave, homeDelete, isHome } from "../lib/home.mjs";
import { parcelReady, checkPackages, guessCarrier, clean } from "../lib/parcel.mjs";

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

// What each collection keeps; anything else sent is dropped.
const CLEAN = {
  events: (b, old = {}) => cleanEvent(b, old),
  work: (b, old = {}) => ({ text: clip(b.text, 300), section: clip(b.section, 40), due: /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : "", time: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || "") ? b.time : "", priority: b.priority === "high" ? "high" : "normal", remind: !!b.remind, rems: Array.isArray(b.rems) ? [...new Set(b.rems.map(Number).filter((x) => [0, 15, 30, 60, 120, 1440, 2880, 10080].includes(x)))] : [0], notes: clip(b.notes, 1500), done: !!b.done, doneAt: b.done ? old.doneAt || Date.now() : null, createdAt: old.createdAt || Date.now() }),
  wsec: (b, old = {}) => ({ name: clip(b.name, 40) || "Section", order: Number.isFinite(+b.order) ? +b.order : old.order || Date.now() }),
  todo: (b, old = {}) => ({ text: clip(b.text, 300), due: /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : "", done: !!b.done, doneAt: b.done ? old.doneAt || Date.now() : null, notes: clip(b.notes, 1000) }),
  wish: (b, old = {}) => ({ name: clip(b.name, 200), url: /^https?:\/\//i.test(b.url || "") ? clip(b.url, 1000) : "", price: num(b.price), priority: ["high", "med", "low"].includes(b.priority) ? b.priority : "med", notes: clip(b.notes, 1000), got: !!b.got, gotAt: b.got ? old.gotAt || Date.now() : null }),
  pkgs: (b, old = {}) => {
    const tracking = clean(b.tracking).slice(0, 40);
    const carrier = ["usps", "ups", "fedex", "dhl", "intl", "amazon"].includes(b.carrier) ? b.carrier : guessCarrier(tracking);
    const keep = tracking === clean(old.tracking) ? old : {};
    return { ...keep, tracking, carrier, label: clip(b.label, 120), from: clip(b.from, 120), archived: !!b.archived, ...(keep.createdAt ? {} : { createdAt: Date.now() }) };
  },
};

// The gun ledger was removed; clear any of its saved data once.
async function clearGuns(s) {
  if (await s.get("meta/guns-cleared", { type: "json" })) return;
  const { blobs } = await s.list({ prefix: "guns/" });
  await Promise.all(blobs.map((b) => s.delete(b.key)));
  await s.delete("meta/seeded");
  await s.setJSON("meta/guns-cleared", { at: Date.now() });
}

async function login(req, s) {
  const want = env("LIFE_LINK_KEY");
  if (!want) return json({ error: "LIFE_LINK_KEY isn’t set on the Netlify project yet." }, 503);
  const lock = (await s.get("meta/login", { type: "json" })) || { fails: 0, until: 0 };
  if (lock.until > Date.now()) return json({ error: "Too many tries. Wait 15 minutes." }, 429);
  const b = await req.json().catch(() => ({}));
  if (!same(String(b.key || ""), want)) {
    const fails = (lock.fails || 0) + 1;
    await s.setJSON("meta/login", fails >= 5 ? { fails: 0, until: Date.now() + 15 * 60e3 } : { fails, until: 0 });
    return json({ error: "That link isn’t right" }, 401);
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
  if (!(await signedIn(req))) return json({ error: "signin" }, 401);

  try {
    if (parts[0] === "all" && m === "GET") {
      await clearGuns(s);
      const out = {};
      const hp = homeTodos();
      for (const c of COLS) out[c] = await readPrefix(s, c + "/");
      out.todo = [...out.todo, ...(await hp)];
      out.status = { parcel: parcelReady(), push: pushReady(), finance: !!env("FINANCE_PIN"), trim: !!env("LIFE_FEED_KEY"), photos: true };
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
      if (col === "todo" && isHome(id)) {
        if (m === "PUT") return json(await homeSave(id, await req.json().catch(() => ({}))));
        if (m === "DELETE") { await homeDelete(id); return json({ ok: true }); }
      }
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

    if (parts[0] === "trim") return json(await trimData());
    if (parts[0] === "money") return json(await moneyData(s, 60, { sync: !!new URL(req.url).searchParams.get("sync") }));
    if (parts[0] === "vault") return vault(req, s, parts.slice(1));
    if (parts[0] === "gv") return gunvault(req, s, parts.slice(1));
    if (parts[0] === "pw") return passwords(req, s, parts.slice(1));

    if (parts[0] === "pkgs" && parts[1] === "check" && m === "POST") {
      const r = await checkPackages(s);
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
      if (parts[1] === "test" && m === "POST") return json(await sendPush(s, { title: "Notifications Enabled", body: "Calendar reminders and delivery updates will appear on this device.", tag: "test", url: "/#cal" }));
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String(e.message || e).slice(0, 300) }, 500);
  }
};

export const config = { path: "/api/*" };
