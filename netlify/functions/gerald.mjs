// Gerald — Jeff's assistant inside Life. Claude through Netlify's AI Gateway (no API key to manage).
// Each request gets a fresh fact sheet (to-dos, wish list, packages, Trim sales + incoming POs, bank accounts and
// recent transactions) and a small set of tools for changing Life's own lists. Gerald can't move money or touch
// the other apps; it only reads them.
import Anthropic from "@anthropic-ai/sdk";
import { cleanEvent, agendaLines } from "../lib/calendar.mjs";
import { store, json, clip, num, newId, readPrefix, signedIn } from "../lib/common.mjs";
import { trimData, moneyData } from "../lib/feeds.mjs";
import { homeTodos, homeSave, isHome } from "../lib/home.mjs";
import { guessCarrier, clean, checkPackages, parcelReady } from "../lib/parcel.mjs";

const MODEL = "claude-sonnet-5-5";
const $ = (n) => "$" + (+n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nowNY = () => new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
const todayNY = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function factSheet({ todo, wish, pkgs, trim, money, gv, pw, events, work = [], wsec = [] }) {
  const out = [];
  out.push(`Meineke task sections: ${wsec.map((x) => x.name).join(", ") || "none yet"}`);
  const wopen = work.filter((t) => !t.done).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  out.push(`## Meineke Tasks — Jeff's work tasks as District Manager (${wopen.length} open)`);
  wopen.forEach((t) => out.push(`- [work ${t.id}] ${t.text}${t.section ? ` [section ${t.section}]` : ""}${t.priority === "high" ? " [HIGH]" : ""}${t.due ? ` (due ${t.due}${t.time ? " " + t.time : ""})` : ""}${t.notes ? ` — ${t.notes}` : ""}`));
  const wdone = work.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 8);
  if (wdone.length) out.push(`Recently finished: ${wdone.map((t) => t.text).join("; ")}`);
  out.push("");
  const open = todo.filter((t) => !t.done).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  out.push(`## To-do (${open.length} open)`);
  open.forEach((t) => out.push(`- [id ${t.id}] ${t.text}${t.src === "home" ? " [household chore, shared with Lindsey" + (t.repeat ? ", repeats " + t.repeat : "") + "]" : ""}${t.due ? ` (due ${t.due})` : ""}${t.notes ? ` — ${t.notes}` : ""}`));
  const done = todo.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 10);
  if (done.length) out.push(`Recently done: ${done.map((t) => t.text).join("; ")}`);

  const wl = wish.filter((w) => !w.got);
  out.push(`\n## Wish list (${wl.length} items, ${$(wl.reduce((s, w) => s + (+w.price || 0), 0))})`);
  wl.forEach((w) => out.push(`- [id ${w.id}] ${w.name}${w.price ? " " + $(w.price) : ""} · ${w.priority} priority${w.url ? " · " + w.url : ""}${w.notes ? " — " + w.notes : ""}`));

  const act = pkgs.filter((p) => !p.delivered && !p.archived);
  out.push(`\n## Personal packages on the way (${act.length})`);
  act.forEach((p) => out.push(`- [id ${p.id}] ${p.label || "Package"}${p.from ? " from " + p.from : ""} · ${p.carrier} ${p.tracking} · ${p.status || "not checked yet"}${p.summary && p.summary !== p.status ? " · " + p.summary : ""}${p.expected ? " · expected " + p.expected : ""}`));
  const recent = pkgs.filter((p) => p.delivered).sort((a, b) => (b.deliveredAt || 0) - (a.deliveredAt || 0)).slice(0, 5);
  if (recent.length) out.push(`Recently delivered: ${recent.map((p) => `${p.label || p.tracking} (${new Date(p.deliveredAt).toLocaleDateString("en-US")})`).join("; ")}`);

  out.push(`\n## Trim Wellness (Jeff's supplement business; week runs Mon–Sun)`);
  if (trim.ready) {
    const r = (x) => `${$(x.sales)} from ${x.orders} orders${x.profit != null ? `, ${$(x.profit)} profit` : ""}`;
    out.push(`Today ${r(trim.daily)} · Yesterday ${r(trim.yesterday)} · Week to date ${r(trim.wtd)} (last week same point: ${$(trim.lastWeekToDate.sales)}) · Month to date ${$(trim.mtd.sales)} · Year to date ${$(trim.ytd.sales)}${trim.ytd.sheet ? ` (incl. ${$(trim.ytd.sheet)} from the pre-tracker P&L sheet)` : ""}`);
    out.push(`This week by day: ${trim.week.map((d) => `${d.day} ${$(d.sales)}`).join(", ")}`);
    const inc = trim.incoming || [];
    out.push(`Incoming purchase orders (${inc.length}):`);
    inc.forEach((po) => out.push(`- PO ${po.orderNo || "?"} from ${po.supplier || "?"} (${po.date || "no date"}, ${po.status}): ${(po.items || []).map((i) => `${i.qty}× ${i.name}`).join(", ") || "no items listed"}; packages: ${(po.packages || []).map((k) => `${k.carrier || ""} ${k.tracking} ${k.delivered ? "DELIVERED" : k.status || "no scans yet"}${k.summary ? " (" + k.summary + ")" : ""}`).join("; ") || "no tracking yet"}`));
  } else out.push(`Not available right now: ${trim.why}`);

  out.push(`\n## Money (Blumenfeld Finance / Plaid; Jeff's view)`);
  if (money.ready) {
    out.push(`Cash ${$(money.cash)} · Credit card balances owed ${$(money.credit)}${money.lastSync ? ` · banks last synced ${money.lastSync}` : ""}`);
    money.accounts.forEach((a) => out.push(`- ${a.name}${a.institution ? " (" + a.institution + ")" : ""}${a.mask ? " ··" + a.mask : ""}: ${a.type} ${$(a.balance)}${a.limit ? ` of ${$(a.limit)} limit` : ""}`));
    out.push(`Transactions, newest first (positive = money out, negative = money in):`);
    money.transactions.forEach((t) => out.push(`${t.date} | ${t.name} | ${t.amount} | ${t.account}${t.pending ? " | pending" : ""}`));
  } else out.push(`Not available right now: ${money.why}`);
  if (events) { out.push(`## Calendar — next 14 days (today is ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date())})`); const l = agendaLines(events); out.push(...(l.length ? l : ["- Nothing scheduled"])); }
  // Gun Vault (no serial numbers are shared with the model)
  if (gv) {
    const sum = (p) => (p || []).reduce((a, x) => a + (+x.price || 0), 0);
    out.push(`## Gun Vault`);
    gv.firearms.forEach((g) => out.push(`- Firearm: ${g.name} (${[g.caliber, g.type].filter(Boolean).join(", ")}) — build value $${Math.round(sum(g.parts) + sum(g.customWork))}`));
    gv.nfa.forEach((n) => out.push(`- NFA: ${n.name} (${[n.itemType, n.caliber, n.form, n.status].filter(Boolean).join(", ")}) $${Math.round(+n.price || 0)}${n.hostId ? ` on ${gv.firearms.find((g) => g.id === n.hostId)?.name || n.hostId}` : ""}`));
    out.push(`- Mags: ${gv.mags.map((m) => `${m.name} ${m.caliber || ""} x${m.qty || 0}`).join("; ")}`);
    out.push(`- Spares: ${gv.spares.map((x) => x.name).join("; ")}`);
    out.push(`- Gear: ${gv.gear.map((x) => x.name).join("; ")}`);
  }
  // Password logins: only names, usernames, websites and categories, sent by the phone while the vault is unlocked.
  // Passwords never leave the phone.
  if (pw === "locked") out.push("## Passwords\n- The password vault is locked on Jeff's phone. If he asks about a login, tell him to unlock Passwords in Life and ask again.");
  else if (Array.isArray(pw)) {
    out.push(`## Password logins (${pw.length}; passwords are NOT included and you never see them)`);
    pw.forEach((x) => out.push(`- [login ${x.id}] ${x.t}${x.c ? ` · ${x.c}` : ""}${x.u ? ` · user ${x.u}` : ""}${x.h ? ` · ${x.h}` : ""}`));
  }
  return out.join("\n");
}

const SYSTEM = (facts) => `You are Gerald, the personal assistant inside "Life", Jeff Blumenfeld's private app. Jeff is a district manager for an auto-service franchise and runs Trim Wellness, a supplement business, on the side; he's married to Lindsey and lives in Newville, PA.
Style: a discreet, sharp executive assistant. Lead with the answer. Short — usually 1–4 sentences or a tight list. Plain text with light markdown (bold, short lists) only. Casual is fine; swearing is fine if Jeff does. Numbers as $1,234.
Rules:
- Answer only from the data below or what Jeff tells you. If it isn't there, say so plainly and say where it would come from. Never invent amounts, dates or statuses.
- Do arithmetic carefully when asked for totals (e.g. spending at a merchant); state the date range you covered. The transaction list may not reach far back.
- Use the tools to change Life's lists when Jeff asks (add/complete to-dos, add wish-list items, track packages). Confirm what you did in one line. For anything outside these tools (moving money, editing Trim orders, the finance app), say you can't do that from here.
- Don't give investment, tax or legal verdicts; give the facts he needs.
- Calendar: you can add events/reminders with add_event (e.g. meds daily at 8am → kind "med", repeat "daily"). Default reminders are at the time and 24 hours before unless Jeff says otherwise; for daily meds use just [0].
- Passwords: you only see login names, usernames, websites and categories, never passwords. When Jeff asks about a login, answer with the username/site and add the marker [[login:ID]] (the login's id) so the app shows a button that opens it, where he can view or copy the password. Never ask Jeff to tell you a password.
It is now ${nowNY()} (America/New_York). Today's date: ${todayNY()}.

# Jeff's live data
${facts}`;

const TOOLS = [
  { name: "add_event", description: "Add an event or reminder to Jeff's calendar (Life sends push reminders). Times are Jeff's local Eastern time.", input_schema: { type: "object", properties: { title: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD (first occurrence)" }, time: { type: "string", description: "HH:MM 24-hour; omit for all-day" }, end: { type: "string", description: "HH:MM, optional" }, kind: { type: "string", enum: ["work", "med", "appt", "personal", "bill", "other"] }, repeat: { type: "string", enum: ["none", "daily", "weekdays", "days", "weekly", "biweekly", "monthly", "yearly"], description: "\"days\" = specific days of the week (set days)" }, days: { type: "array", items: { type: "number" }, description: "For repeat \"days\": 0=Sun … 6=Sat" }, until: { type: "string", description: "YYYY-MM-DD last day, optional" }, reminders: { type: "array", items: { type: "number", enum: [0, 5, 15, 30, 60, 120, 1440, 2880, 10080] }, description: "Minutes before to remind; 0 = at the time, 1440 = 24 hours before. Default [0, 1440]" }, location: { type: "string" }, notes: { type: "string" } }, required: ["title", "date"] } },
  { name: "delete_event", description: "Delete a calendar event by its id.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "add_todo", description: "Add an item to Jeff's to-do list.", input_schema: { type: "object", properties: { text: { type: "string" }, due: { type: "string", description: "YYYY-MM-DD, optional" }, notes: { type: "string" } }, required: ["text"] } },
  { name: "add_work_task", description: "Add a Meineke (work) task for Jeff. Use this for anything about his stores, managers, techs, district or Emig Enterprises; use add_todo only for personal things. Set remind true (with rems minutes-before, default [0]) when he asks to be reminded.", input_schema: { type: "object", properties: { text: { type: "string" }, section: { type: "string", description: "One of Jeff's Meineke task sections, if one fits (see the list in the fact sheet)" }, due: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM 24-hour, optional" }, priority: { type: "string", enum: ["high", "normal"] }, remind: { type: "boolean" }, rems: { type: "array", items: { type: "number", enum: [0, 15, 30, 60, 120, 1440, 2880, 10080] } }, notes: { type: "string" } }, required: ["text"] } },
  { name: "complete_work_task", description: "Mark a Meineke task done by its id.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "complete_todo", description: "Mark a to-do done by its id.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "add_wish", description: "Add an item to Jeff's wish list.", input_schema: { type: "object", properties: { name: { type: "string" }, price: { type: "number" }, url: { type: "string" }, priority: { type: "string", enum: ["high", "med", "low"] }, notes: { type: "string" } }, required: ["name"] } },
  { name: "track_package", description: "Start tracking a personal package by tracking number.", input_schema: { type: "object", properties: { tracking: { type: "string" }, label: { type: "string", description: "What it is" }, from: { type: "string", description: "Store or sender" } }, required: ["tracking"] } },
];

async function runTool(s, name, a) {
  if (name === "add_event") {
    const id = newId(), ev = cleanEvent(a);
    await s.setJSON("events/" + id, ev);
    return `Added event ${id}: ${ev.title} on ${ev.date}${ev.time ? " at " + ev.time : " (all day)"}${ev.repeat !== "none" ? ", repeats " + ev.repeat : ""}; reminders ${ev.reminders.join(",")} min before`;
  }
  if (name === "delete_event") {
    const k = "events/" + clip(a.id, 40), doc = await s.get(k, { type: "json" });
    if (!doc) return "No event with that id.";
    await s.delete(k); return `Deleted event: ${doc.title}`;
  }
  if (name === "add_todo") {
    const id = newId();
    await s.setJSON("todo/" + id, { text: clip(a.text, 300), due: /^\d{4}-\d{2}-\d{2}$/.test(a.due || "") ? a.due : "", done: false, doneAt: null, notes: clip(a.notes, 1000) });
    return `Added to-do ${id}: ${a.text}${a.due ? " due " + a.due : ""}`;
  }
  if (name === "add_work_task") {
    const id = newId(), D = /^\d{4}-\d{2}-\d{2}$/, T = /^([01]\d|2[0-3]):[0-5]\d$/;
    await s.setJSON("work/" + id, { text: clip(a.text, 300), section: clip(a.section, 40), due: D.test(a.due || "") ? a.due : "", time: T.test(a.time || "") ? a.time : "", priority: a.priority === "high" ? "high" : "normal", remind: !!a.remind && D.test(a.due || ""), rems: Array.isArray(a.rems) && a.rems.length ? a.rems : [0], notes: clip(a.notes, 1500), done: false, doneAt: null, createdAt: Date.now() });
    return `Added Meineke task ${id}: ${a.text}${a.section ? " in " + a.section : ""}${a.due ? " due " + a.due : ""}`;
  }
  if (name === "complete_work_task") {
    const k = "work/" + clip(a.id, 40), doc = await s.get(k, { type: "json" });
    if (!doc) return "No Meineke task with that id.";
    await s.setJSON(k, { ...doc, done: true, doneAt: Date.now() }); return `Marked done: ${doc.text}`;
  }
  if (name === "complete_todo") {
    if (isHome(a.id)) { const t = await homeSave(a.id, { done: true }); return `Marked done in the household app too: ${t.text}`; }
    const doc = await s.get("todo/" + clip(a.id, 40), { type: "json" });
    if (!doc) return "No to-do with that id.";
    await s.setJSON("todo/" + a.id, { ...doc, done: true, doneAt: Date.now() });
    return `Marked done: ${doc.text}`;
  }
  if (name === "add_wish") {
    const id = newId();
    await s.setJSON("wish/" + id, { name: clip(a.name, 200), url: /^https?:\/\//i.test(a.url || "") ? clip(a.url, 1000) : "", price: num(a.price), priority: ["high", "med", "low"].includes(a.priority) ? a.priority : "med", notes: clip(a.notes, 1000), got: false, gotAt: null });
    return `Added to wish list: ${a.name}`;
  }
  if (name === "track_package") {
    const tracking = clean(a.tracking).slice(0, 40);
    if (!tracking) return "That tracking number is empty.";
    const id = newId();
    await s.setJSON("pkgs/" + id, { tracking, carrier: guessCarrier(tracking), label: clip(a.label, 120), from: clip(a.from, 120), archived: false, createdAt: Date.now() });
    if (parcelReady()) await checkPackages(s, { read: false }).catch(() => {});
    return `Tracking ${tracking} (${guessCarrier(tracking).toUpperCase()})${a.label ? " — " + a.label : ""}`;
  }
  return "Unknown tool.";
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await signedIn(req))) return json({ error: "signin" }, 401);
  const has = (k) => !!(process.env[k] || Netlify.env.get(k));
  console.log("gerald env", JSON.stringify({ base: has("ANTHROPIC_BASE_URL"), key: has("ANTHROPIC_API_KEY"), gw: has("NETLIFY_AI_GATEWAY_URL"), gwKey: has("NETLIFY_AI_GATEWAY_KEY") }));

  const b = await req.json().catch(() => ({}));
  const cl = (v, n) => String(v ?? "").slice(0, n);
  const pw = b.pw === "locked" ? "locked" : Array.isArray(b.pw) ? b.pw.slice(0, 3000).map((x) => ({ id: cl(x.id, 20).replace(/[^A-Za-z0-9_-]/g, ""), t: cl(x.t, 80), u: cl(x.u, 80), h: cl(x.h, 80), c: cl(x.c, 30) })) : null;
  const history = (Array.isArray(b.messages) ? b.messages : []).slice(-16)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Nothing to answer" }, 400);
  while (history.length && history[0].role !== "user") history.shift();

  const s = store();
  const gvRead = async () => { const o = {}; for (const c of ["firearms", "nfa", "mags", "spares", "gear"]) o[c] = await readPrefix(s, `gv/${c}/`); return o; };
  const [todo, wish, pkgs, trim, money, gv, events, work, wsec] = await Promise.all([
    Promise.all([readPrefix(s, "todo/"), homeTodos()]).then(([a, b]) => [...a, ...b]), readPrefix(s, "wish/"), readPrefix(s, "pkgs/"),
    trimData().catch((e) => ({ ready: false, why: e.message })), moneyData(s, 400).catch((e) => ({ ready: false, why: e.message })),
    gvRead().catch(() => null),
    readPrefix(s, "events/").catch(() => []),
    readPrefix(s, "work/").catch(() => []),
    readPrefix(s, "wsec/").catch(() => []),
  ]);

  // Netlify's AI Gateway normally fills in ANTHROPIC_API_KEY / ANTHROPIC_BASE_URL; pass them explicitly in case
  // they're only visible through Netlify.env.
  const v = (k) => process.env[k] || Netlify.env.get(k) || undefined;
  const ai = new Anthropic({ apiKey: v("ANTHROPIC_API_KEY"), baseURL: v("ANTHROPIC_BASE_URL") });
  const messages = [...history];
  let changed = false, reply = "", why = "";
  try {
    for (let step = 0; step < 4; step++) {
      const r = await ai.messages.create({ model: MODEL, max_tokens: 8000, system: SYSTEM(factSheet({ todo, wish, pkgs, trim, money, gv, pw, events, work, wsec })), tools: TOOLS, messages });
      const text = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
      const uses = r.content.filter((c) => c.type === "tool_use");
      if (!text && !uses.length) { why = `stop=${r.stop_reason} blocks=${r.content.map((c) => c.type).join(",") || "none"}`; console.error("gerald empty", why, JSON.stringify(r.usage || {})); }
      if (!uses.length || r.stop_reason !== "tool_use") { reply = text; break; }
      messages.push({ role: "assistant", content: r.content });
      const results = [];
      for (const u of uses) {
        const out = await runTool(s, u.name, u.input || {}).catch((e) => "Failed: " + e.message);
        results.push({ type: "tool_result", tool_use_id: u.id, content: out });
        changed = true;
      }
      messages.push({ role: "user", content: results });
      reply = text;
    }
  } catch (e) {
    console.error("gerald", e);
    return json({ error: "Gerald couldn’t answer just now. " + String(e.message || e).slice(0, 160) }, 502);
  }
  if (!reply && !changed) return json({ reply: `I didn’t get an answer back that time (${why || "empty reply"}). Try asking again.`, changed });
  return json({ reply: reply || "Done.", changed });
};

export const config = { path: "/gerald" };
