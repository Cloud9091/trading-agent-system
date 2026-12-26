import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { et } from "../market/prices.mjs";
import { folder } from "./paths.mjs";
export function loadPanel(cut) {
  const url = new URL("inputs/panel.json", folder);
  if (!existsSync(url)) return {};
  const { received, digest } = JSON.parse(readFileSync(url));
  if (!(Date.parse(received) <= Date.parse(cut)) || !/^[a-f0-9]{64}$/.test(digest))
    throw Error("wrong panel vintage");
  const raw = readFileSync(new URL(digest + ".json", url));
  if (createHash("sha256").update(raw).digest("hex") !== digest) throw Error("panel changed");
  const prices = {},
    amounts = {},
    members = [];
  const time = et(cut),
    day = time.slice(0, 10);
  for (const [symbol, { industry, bars }] of Object.entries(JSON.parse(raw))) {
    const px = {},
      dv = {};
    for (const [d, [p, v]] of Object.entries(bars))
      if (d < day || (d === day && time.slice(11) >= "16:00")) {
        px[d] = p;
        dv[d] = v;
      }
    if (Object.keys(px).length) {
      prices[symbol] = px;
      amounts[symbol] = dv;
      members.push({ symbol, industry, received });
    }
  }
  const feed = new URL("attention.json", url);
  let attentionFeed;
  if (existsSync(feed)) {
    const { hash, data } = JSON.parse(readFileSync(feed));
    if (createHash("sha256").update(data).digest("hex") !== hash) throw Error("news changed");
    attentionFeed = JSON.parse(data);
  }
  return { prices, amounts, members, version: digest, received, attentionFeed };
}
export async function refreshUniverse(io, cursor, budget) {
  for (let i = 0; i < budget; i++) {
    const page = await io.read(cursor);
    await io.persist(page.rows, page.next);
    cursor = page.next;
    if (!cursor) break;
  }
  return cursor;
}
