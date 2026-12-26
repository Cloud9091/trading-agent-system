import { denyLive } from "../runtime/paths.mjs";
import { loadSettings, resolvePaths } from "../../../dist/config/index.js";
import { checkBriefing, deployBriefing } from "../../../radar/pages.mjs";
import { privateNames, settings } from "../experts/db.mjs";
import { dashboard } from "./view.mjs";

export async function publishPages(db, stamp, model, preview = false) {
  denyLive("pages");
  if (!model.m && !model.p) throw Error("No saved market observation");
  const html = dashboard(db, stamp, { model, publicPage: true });
  if (privateNames(settings()).some((s) => html.toLowerCase().includes(s.toLowerCase())))
    throw Error("private data");
  const { tauricKey } = await loadSettings(process.env, { paths: resolvePaths() });
  const secrets = [
    tauricKey,
    ...Object.entries(process.env)
      .filter(([name]) => /TOKEN|PASSWORD|SECRET|API_?KEY|CREDENTIAL/i.test(name))
      .map(([, s]) => s),
  ];
  if (preview) return checkBriefing(html, secrets);
  return deployBriefing(html, secrets);
}
