// To-Do reminders: every 5 minutes, push any task reminder whose time has come (once each).
import { sendPush } from "./push.mjs";

const TZ = "America/New_York";
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function parts(ms) { const o = {}; for (const p of fmt.formatToParts(new Date(ms))) o[p.type] = p.value; return o; }
const offsetMin = (ms) => { const p = parts(ms); return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000; };
function localToUtc(date, time = "09:00") {
  const [y, m, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  return guess - offsetMin(guess - offsetMin(guess) * 60000) * 60000;
}
const localDate = (ms) => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}`; };
const addDays = (date, n) => { const t = new Date(date + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const clock = (t) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
function dayWord(d, now) { const t = localDate(now); if (d === t) return "today"; if (d === addDays(t, 1)) return "tomorrow"; return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }); }

export async function runReminders(s, now = Date.now()) {
  const sent = (await s.get("meta/rem-sent", { type: "json" })) || {};
  const { blobs } = await s.list({ prefix: "work/" });
  let n = 0;
  for (const b of blobs) {
    const t = await s.get(b.key, { type: "json" });
    if (!t || t.done || !t.due || !t.remind) continue;
    const id = b.key.slice(5), at = localToUtc(t.due, t.time || "09:00");
    for (const off of t.rems && t.rems.length ? t.rems : [0]) {
      const fire = at - off * 60000, key = `work|${id}|${t.due}|${t.time}|${off}`;
      if (fire > now || fire < now - 20 * 60000 || sent[key]) continue;
      const when = off === 0 ? (t.time ? `Due now · ${clock(t.time)}` : "Due today") : off === 1440 ? `Due tomorrow${t.time ? " at " + clock(t.time) : ""}` : off >= 2880 ? `Due ${dayWord(t.due, now)}${t.time ? " at " + clock(t.time) : ""}` : `Due in ${off >= 60 ? off / 60 + (off === 60 ? " hour" : " hours") : off + " minutes"} · ${clock(t.time || "09:00")}`;
      const where = [t.cat === "personal" ? "Personal" : "Work", t.section].filter(Boolean).join(" · ");
      await sendPush(s, { title: t.text, body: `${where} · ${when}`, tag: key, url: "/#todo" });
      sent[key] = now; n++;
    }
  }
  for (const k of Object.keys(sent)) if (sent[k] < now - 3 * 864e5) delete sent[k];
  if (n) await s.setJSON("meta/rem-sent", sent);
  return { sent: n };
}
