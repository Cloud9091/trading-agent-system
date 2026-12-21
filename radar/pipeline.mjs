import { readFileSync } from "node:fs";
export function valid(id) {
  if (typeof id !== "string" || !/^[a-z][a-z0-9_-]*$/.test(id)) throw Error(`invalid plugin/profile ${id}`);
  return id;
}
export function profile(id, seen = new Set()) {
  if (seen.has(id)) throw Error("cyclic profile");
  seen.add(id);
  const {
    extends: parent,
    append = [],
    ...cfg
  } = JSON.parse(readFileSync(new URL(`profiles/${valid(id)}.json`, import.meta.url)));
  const base = parent ? profile(parent, seen) : {};
  return { ...base, ...cfg, layers: [...(cfg.layers ?? base.layers ?? []), ...append] };
}
export async function execute(cfg, context) {
  const inputs = Object.assign(Object.create(null), context.initial);
  for (const { plugin, options = {}, as } of cfg.layers) {
    const layer = (await import(`./layers/${valid(plugin)}.mjs`)).default;
    const key = valid(as ?? layer.provides);
    if (key in inputs) throw Error(`duplicate output ${key}`);
    for (const req of layer.requires ?? []) if (!(req in inputs)) throw Error(`${plugin} requires ${req}`);
    inputs[key] = await layer.run({ ...context, inputs: { ...inputs }, options });
  }
  return inputs;
}
