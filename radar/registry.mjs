import { usage } from "./control.mjs";
import { reviewV2 } from "./grade.mjs";
import { version } from "./predict.mjs";
import { history, record } from "./store.mjs";

// Compare the same horizon and instrument across successive AI calls.
// Leaving a list retires a hypothesis but never changes its original evaluation.
export function transitions(now, previous) {
  const rows = [];
  for (const item of now.ai ?? []) {
    const old = previous?.ai.find((x) => x.h === item.h);
    for (const type of ["sector", "theme", "stock"]) {
      const list = (x) => (!x ? [] : type === "sector" ? x.sector : [x[type]]);
      const a = list(item),
        b = list(old);
      for (const id of new Set([...a, ...b])) {
        const i = a.indexOf(id),
          j = b.indexOf(id);
        const state = i < 0 ? "철회" : j < 0 ? "신규" : i < j ? "강화" : i > j ? "약화" : "유지";
        rows.push({ id, type, state, h: item.h, rank: i + 1, prior: j + 1 });
      }
    }
  }
  return rows;
}
export function registry(db, id, m, cfg) {
  const calls = history(db, id, "v2");
  const evaluations = reviewV2(db, id, m, calls);
  const callsAI = calls.filter((x) => x.ai);
  for (const [i, call] of callsAI.entries()) {
    const previous = callsAI[i + 1];
    const changes = transitions(call, previous);
    for (const item of changes) {
      const key = [call.period, item.h, item.type, item.id].join("/");
      const thesis = (item.state === "철회" ? previous : call).ai.find((x) => x.h === item.h);
      record(
        db,
        id,
        "hypothesis",
        key,
        {
          ...item,
          thesis,
          issuedAt: call.issued,
          priorDate: previous?.date,
          configHash: call.configHash,
          dataHash: call.dataHash,
        },
        call.issued,
      );
    }
    call.changes = changes;
  }
  const ledger = usage(db);
  return {
    version,
    calls,
    evaluations,
    ledger: { ...ledger, jobs: ledger.jobs.slice(0, 30), limits: cfg.v2.limits },
  };
}
