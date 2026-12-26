import { selection } from "../runtime/config.mjs";
import { remember, reserve } from "./pipeline.mjs";
import { comparison, rank } from "./rank.mjs";
import { compareQuestion, request } from "./research.mjs";
export async function weeklyPair(db, cut, card, input, { run, clock = () => new Date().toISOString() } = {}) {
  const packet = {
    sources: card.sources,
    market: card.market,
    prior: remember(db, "I", cut),
    followers: card.screen.followers,
  };
  const blind = await request(db, "insight", cut, compareQuestion(cut, packet), run);
  const augmented = await request(db, "insight", cut, compareQuestion(cut, packet, input.claims), run);
  const B = rank(db, blind.answer.ideas, card.sources, card.day, "I", undefined, card.screen.strong);
  const P = rank(
    db,
    augmented.answer.ideas,
    [...card.sources, ...input.claims],
    card.day,
    "P",
    undefined,
    card.screen.strong,
  );
  return {
    cut,
    issued: clock(),
    screen: card.screen,
    sourceCut: card.cut,
    base: card.id,
    experiment: selection().experiment,
    B,
    P,
    changes: comparison(B.all, P.all),
    input: input.fingerprint,
  };
}

export function storePair(db, id, pair) {
  db.tx(() => {
    db.run("INSERT INTO swing_pairs VALUES(?,?,?)", id, pair.cut, JSON.stringify(pair));
    for (const arm of ["B", "P"]) reserve(db, id, arm, pair[arm]);
  });
}
