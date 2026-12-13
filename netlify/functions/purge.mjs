// One-time cleanup (temporary): deletes Gun Vault, Photo Vault, Wish List, Calendar and old To-Do data for good.
import { getStore } from "@netlify/blobs";
import { store } from "../lib/common.mjs";

export default async () => {
  const s = store(), bin = getStore({ name: "life-photos", consistency: "strong" }), out = {};
  for (const p of ["gv/", "wish/", "events/", "albums/", "photos/", "todo/", "meta/gv", "meta/cal"]) {
    const { blobs } = await s.list({ prefix: p });
    for (const b of blobs) await s.delete(b.key);
    out[p] = blobs.length;
  }
  const { blobs } = await bin.list();
  let n = 0;
  for (const b of blobs) if (!b.key.startsWith("pwf/") && !b.key.startsWith("fav/")) { await bin.delete(b.key); n++; }
  out.files = n;
  out.left = (await s.list()).blobs.map((b) => b.key.split("/")[0]).reduce((a, k) => ((a[k] = (a[k] || 0) + 1), a), {});
  console.log("purge", JSON.stringify(out));
};
export const config = { schedule: "* * * * *" };
