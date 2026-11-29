export default async () => {
  const h = await (await fetch("https://nag-complex.netlify.app/")).text();
  const grab = (k, b = 300, a = 500, max = 4) => { const o = []; let i = 0; while ((i = h.indexOf(k, i + 1)) > 0 && o.length < max) o.push(h.slice(i - b, i + a).replace(/\s+/g, " ")); return o; };
  console.log("nagprobe3", JSON.stringify({ call: grab("async function call", 50, 700, 1), next: grab("nextId", 200, 300, 4), done: grab('api("PUT"', 150, 250, 4), post: grab('api("POST"', 150, 250, 3) }));
};
export const config = { schedule: "* * * * *" };
