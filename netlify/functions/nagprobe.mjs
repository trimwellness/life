// Temporary: look at the household app's task feed so it can be imported. Removed right after.
export default async () => {
  const out = {};
  for (const u of ["https://nag-complex.netlify.app/", "https://nag-complex.netlify.app/api/tasks", "https://nag-complex.netlify.app/api/sync"]) {
    try { const r = await fetch(u); const t = await r.text(); out[u] = r.status + " " + (u.endsWith("/") ? (t.match(/<title>[^<]*<\/title>/) || [""])[0] + " " + t.length : t.replace(/\s+/g, " ").slice(0, 1500)); } catch (e) { out[u] = "ERR " + e.message; }
  }
  console.log("nagprobe", JSON.stringify(out));
};
export const config = { schedule: "* * * * *" };
