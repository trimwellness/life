export default async () => {
  const h = await (await fetch("https://nag-complex.netlify.app/")).text();
  const snips = []; let i = 0;
  while ((i = h.indexOf("api/tasks", i + 1)) > 0 && snips.length < 8) snips.push(h.slice(i - 250, i + 250).replace(/\s+/g, " "));
  const w = []; let j = 0; while ((j = h.indexOf("who", j + 1)) > 0 && w.length < 6) { const s = h.slice(j - 80, j + 120); if (/option|both|us\b|value/.test(s)) w.push(s.replace(/\s+/g, " ")); }
  const t = (await (await fetch("https://nag-complex.netlify.app/api/tasks")).json()).tasks;
  const open = t.filter((x) => !x.done).map((x) => [x.who, x.title, x.due, x.priority, x.repeat]);
  console.log("nagprobe2", JSON.stringify({ n: t.length, whos: [...new Set(t.map((x) => x.who))], open, snips, w }));
};
export const config = { schedule: "* * * * *" };
