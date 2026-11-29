// Live link to the household app ("Doing Life With You", nag-complex). Jeff's chores there show in Life's To-Do,
// and checking one off here checks it off there — so Lindsey sees it, and weekly chores roll forward on their side.
const BASE = "https://nag-complex.netlify.app/api/tasks";
const H = { "content-type": "application/json", "x-who": "jeff" };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
export const isHome = (id) => typeof id === "string" && id.startsWith("h-");

async function raw() {
  const r = await fetch(BASE, { headers: H, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error("household app " + r.status);
  return (await r.json()).tasks || [];
}
const toLife = (t) => ({ id: "h-" + t.id, text: t.title, due: t.due || "", notes: t.notes || "", done: !!t.done, doneAt: t.doneAt || null, src: "home", by: t.by, repeat: t.repeat && t.repeat !== "none" ? t.repeat : "", priority: t.priority });

// Jeff's open chores plus the last two weeks of finished ones. Never throws: if the app is down, To-Do just shows Life's own items.
export async function homeTodos() {
  try {
    const cut = Date.now() - 14 * 864e5;
    return (await raw()).filter((t) => t.who === "jeff" && (!t.done || (t.doneAt || 0) > cut)).map(toLife);
  } catch (e) { console.error("homeTodos", e.message); return []; }
}

export async function homeSave(id, b) {
  const real = id.slice(2), cur = (await raw()).find((t) => t.id === real);
  if (!cur) throw new Error("That chore is gone from the household app");
  const body = { ...cur, title: String(b.text ?? cur.title).slice(0, 300), due: /^\d{4}-\d{2}-\d{2}$/.test(b.due || "") ? b.due : b.due === "" ? "" : cur.due, notes: String(b.notes ?? cur.notes ?? "").slice(0, 1000), done: b.done === undefined ? cur.done : !!b.done, today: today() };
  const r = await fetch(`${BASE}/${real}`, { method: "PUT", headers: H, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "household app " + r.status);
  return toLife(d.task || body);
}

export async function homeDelete(id) {
  const r = await fetch(`${BASE}/${id.slice(2)}`, { method: "DELETE", headers: H, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("household app " + r.status);
}
