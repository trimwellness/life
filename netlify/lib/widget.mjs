// Read-only feed for the iPhone home-screen widget: open tasks and packages by section. No money: that stays behind the PIN.
import { readPrefix } from "./common.mjs";

const TZ = "America/New_York";
const day = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(ms));
const addDay = (d, n) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

function bucket(p, today) {
  const d = p.expectedTs ? day(p.expectedTs) : /^\d{4}-\d{2}-\d{2}/.test(p.expected || "") ? p.expected.slice(0, 10) : "";
  if (p.delivered || p.statusCode === 0) return "delivered";
  if (p.statusCode === 4 || d === today) return "today";
  if (d === addDay(today, 1)) return "tomorrow";
  if (p.carrier !== "amazon" && (p.statusCode === undefined || p.statusCode === 5 || p.statusCode === 8)) return "notShipped";
  return "transit";
}

export async function widgetFeed(s) {
  const today = day(Date.now());
  const [work, pkgs] = await Promise.all([readPrefix(s, "work/"), readPrefix(s, "pkgs/")]);
  const open = work.filter((t) => !t.done).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (a.time || "").localeCompare(b.time || "") || (a.priority === "high" ? -1 : 0));
  const tasks = open.slice(0, 30).map((t) => ({ id: t.id, text: t.text, cat: t.cat === "personal" ? "personal" : "work", list: t.section || "", due: t.due || "", time: t.time || "", high: t.priority === "high" }));
  const pk = pkgs.filter((p) => !p.archived).map((p) => ({ label: p.label || p.from || "Package", status: p.summary || p.status || "", section: bucket(p, today) }));
  return { today, open: open.length, personal: open.filter((t) => t.cat === "personal").length, work: open.filter((t) => t.cat !== "personal").length, overdue: open.filter((t) => t.due && t.due < today).length, dueToday: open.filter((t) => t.due === today).length, tasks, pkgs: pk, at: Date.now() };
}
