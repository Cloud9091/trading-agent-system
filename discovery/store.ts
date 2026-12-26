import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { type Kind, type Message, parseMessage } from "../specs/investing/contracts.ts";
import { hash, peers } from "./domain.ts";
import type { Research } from "./engine.ts";
import type { Tape } from "./market.ts";

const dayMs = 86400000;
// Simulated end-of-day clock. Actual retrieval timestamps remain in the frozen input manifest.
const stamp = (day: string) => Date.parse(`${day}T23:59:59Z`);
type Note = {
  role: string;
  model: string;
  key: string;
  usage: { inputTokens: number; outputTokens: number };
  rows: { id: string; key: string; answer: Record<string, string> }[];
};
export function project(db: DatabaseSync, run: string, research: Research, tape: Tape, notes: Note[]) {
  db.exec(readFileSync(new URL("../specs/investing/schema.sql", import.meta.url), "utf8"));
  db.exec("BEGIN IMMEDIATE");
  const days = Object.keys(tape).sort();
  const insert = db.prepare(
    "INSERT INTO journal(id,kind,schema_version,stream,revision,idem,trace,parents,occurred_ms,published_ms,received_ms,available_ms,recorded_ms,source_ref,rights,digest,payload) VALUES (?,?,1,?,1,?,?,?,?,?,?,?,?,?,'private',?,?)",
  );
  function emit<K extends Kind>(
    key: string,
    kind: K,
    payload: Message<K>["payload"],
    ms: number,
    parents: string[],
    trace: string,
    ref = "local",
    published: number | null = null,
  ) {
    const event = parseMessage({
      id: key,
      kind,
      stream: key,
      revision: 1,
      idem: key,
      schemaVersion: 1,
      trace,
      parents,
      occurredMs: published,
      publishedMs: published,
      receivedMs: ms,
      availableMs: ms,
      recordedMs: ms,
      sourceRef: ref,
      rights: "private",
      payload,
    });
    insert.run(
      key,
      kind,
      key,
      key,
      trace,
      JSON.stringify(parents),
      published,
      published,
      ms,
      ms,
      ms,
      ref,
      hash(event),
      JSON.stringify(event.payload),
    );
    return key;
  }
  const entity = (id: string, type: string) =>
    db.prepare("INSERT OR IGNORE INTO entity VALUES(?,?)").run(id, type);
  try {
    for (const k of new Set(research.intake.map((x) => x.event.source)))
      db.prepare("INSERT INTO source VALUES(?,1,0,0,0,86400000,NULL,NULL,NULL)").run(k);
    db.prepare("INSERT INTO experiment VALUES(?,0,0,?,?)").run(
      run,
      run,
      JSON.stringify({ mode: "historical-watch", run }),
    );
    const sourceRefs = new Map<string, string>();

    for (const [index, day] of days.entries()) {
      const time = stamp(day);
      const rows = research.intake.filter((x) => x.day === day);
      for (const { event, kind } of rows) {
        if (kind === "duplicate" || kind === "challenge") continue;
        const ref = emit(
          `src-${event.id}`,
          "source.observed",
          {
            source: event.source,
            externalId: event.id,
            sourceRev: event.digest,
            origin: event.origin ?? event.url,
            precision: event.instant ? "instant" : "day",
            useFor: "research",
            supersedes: event.supersedes ? (sourceRefs.get(event.supersedes) ?? null) : null,
            contentRef: event.digest,
          },
          time,
          [],
          event.id,
          event.url,
          event.instant ? Date.parse(event.instant) : null,
        );
        sourceRefs.set(event.id, ref);
        db.prepare("INSERT INTO observation VALUES(?,?,?,?,?,?,?,?)").run(
          ref,
          event.source,
          event.id,
          event.digest,
          event.origin ?? event.url,
          event.instant ? "instant" : "day",
          "research",
          event.supersedes ? (sourceRefs.get(event.supersedes) ?? null) : null,
        );
        const body = {
          incident: event.id,
          refs: [ref],
          route: kind === "recheck" ? ("recheck" as const) : ("new" as const),
          cycles: research.routes.filter((x) => x.event.id === event.id).map((r) => r.cycle),
        };
        const ev = emit(`incident-${event.id}`, "incident.grouped", body, time, [ref], event.id);
        db.prepare("INSERT INTO incident VALUES(?,?)").run(event.id, ev);
        db.prepare("INSERT INTO incident_evidence VALUES(?,?)").run(event.id, ref);
      }
      for (const t of ["SPY", ...peers]) {
        const price = tape[day]?.[t];
        if (!price) continue;
        entity(t, "instrument");
        const priceMicro = Math.round(price * 1e6);
        const ev = emit(
          `px-${day}-${t}`,
          "market.sample",
          {
            instrument: t,
            asOf: time,
            basis: "adjusted",
            priceMicro,
            field: "close",
            size: null,
            volume: null,
            state: "closed",
          },
          time,
          [],
          day,
          "local-yahoo",
        );
        db.prepare("INSERT INTO market_sample VALUES(?,?,?,'adjusted','close',?,NULL,NULL,'closed')").run(
          ev,
          t,
          time,
          priceMicro,
        );
      }
      for (const r of research.routes
        .filter((x) => x.day === day)
        .sort(
          (a, b) =>
            rows.findIndex((x) => x.event.id === a.event.id) -
            rows.findIndex((x) => x.event.id === b.event.id),
        )) {
        const a = r.event,
          ref = sourceRefs.get(a.id);
        if (!ref) throw Error("missing evidence");
        const sourceId = `incident-${a.id}`,
          c = r.cycle,
          t = r.rule.target;
        const ce = emit(
          c,
          "cycle.changed",
          {
            cycle: c,
            narrative: t,
            incidents: [a.id],
            previous: r.previous,
            state: "discovered",
            reason: r.phase,
          },
          time,
          [sourceId],
          a.id,
        );
        db.prepare("INSERT OR IGNORE INTO narrative VALUES(?,?)").run(t, ce);
        db.prepare("INSERT INTO cycle VALUES(?,?,?,?)").run(c, t, r.previous, ce);
        db.prepare("INSERT INTO cycle_incident VALUES(?,?)").run(c, a.id);
        const nodes = [r.rule.event, r.rule.demand, r.rule.via, `theme-${t}`];
        const edges: string[] = [];
        for (const [j, x] of nodes.entries()) {
          entity(x, "industry");
          const from = nodes[j - 1];
          if (!from) continue;
          const edge = `${c}-e${j}`;
          const ev = emit(
            edge,
            "edge.assessed",
            {
              edge,
              from,
              to: x,
              relation: "may_increase",
              direction: "positive",
              region: "unverified",
              validFrom: time,
              validUntil: null,
              lagSessions: 0,
              state: "inferred",
              refs: [ref],
              counters: [],
              reviewMs: time + 7 * dayMs,
            },
            time,
            [ref, ce],
            a.id,
          );
          db.prepare("INSERT INTO relation VALUES(?,?,?,?,'may_increase',?,NULL,?)").run(
            ev,
            edge,
            from,
            x,
            time,
            time + 7 * dayMs,
          );
          db.prepare("INSERT INTO path_edge VALUES(?,?,?,?,1)").run(c, c, j, ev);
          edges.push(ev);
        }
        for (const f of r.firms) {
          entity(f.ticker, "instrument");
          const ev = emit(
            `${c}-${f.ticker}`,
            "candidate.reviewed",
            {
              cycle: c,
              entity: f.ticker,
              paths: [c],
              route: r.phase,
              priced: "unknown",
              role: f.role,
              eligible: false,
              reason: f.reason,
              refs: [ref],
            },
            time,
            edges,
            a.id,
          );
          db.prepare("INSERT INTO candidate VALUES(?,?,?,?,?,0)").run(ev, c, f.ticker, r.phase, f.reason);
        }
        if (r.status !== "watch") continue;
        const seq = Number(db.prepare("SELECT max(seq) n FROM journal").get()?.n);
        const priceRefs = days
          .slice(index - 20, index + 1)
          .flatMap((d) => ["SPY", ...peers].filter((sym) => tape[d]?.[sym]).map((sym) => `px-${d}-${sym}`));
        const refs = [ref, ce, ...edges, ...priceRefs];
        db.prepare("INSERT INTO snapshot VALUES(?,?,?,'SPY-panel',?,?,?)").run(
          c,
          time,
          seq,
          hash(peers),
          run,
          JSON.stringify({ refs, sourceDigest: a.digest, retrieved: a.observed, run }),
        );
        const link = db.prepare("INSERT INTO snapshot_ref VALUES(?,?)");
        for (const x of refs) link.run(c, x);
        const claims = [
          { statement: a.title.slice(0, 250), kind: "fact" as const, refs: [ref] },
          { statement: nodes.join(" → "), kind: "inference" as const, refs: [ref] },
        ];
        const counter = { statement: r.review.counter, kind: "inference" as const, refs: [ref] };
        const reviewer = `review-${c}`;
        const reviewed = emit(
          reviewer,
          "research.completed",
          {
            run: reviewer,
            snapshot: c,
            role: "rule-counter",
            claims,
            counter,
            next: [],
            inputTokens: 0,
            outputTokens: 0,
          },
          time,
          [ref],
          a.id,
        );
        db.prepare("INSERT INTO research_run VALUES(?,?,?,'rules-v1',?,?,0,0,?,?)").run(
          reviewer,
          c,
          "rule-counter",
          hash(counter),
          reviewed,
          day,
          time,
        );
        for (const horizon of ["rotation", "growth"] as const) {
          const thesis = `${c}-${horizon}`;
          const sessions = horizon === "growth" ? 252 : 63;
          // A wall-clock review deadline is never substituted for a missing trading session in performance.
          const expires = days[index + sessions]
            ? stamp(String(days[index + sessions]))
            : time + (sessions === 63 ? 100 : 380) * dayMs;
          const condition = (label: string, field: string) => ({
            id: `${thesis}-${label}`,
            field,
            op: "verified" as const,
            value: true,
            unit: "boolean",
            source: "primary",
            dueMs: expires,
            whenFalse: "review" as const,
            missing: "pause" as const,
          });
          const confirm = condition("confirm", horizon === "growth" ? r.review.growth : r.review.confirm);
          const invalidate = condition("invalidate", r.review.disprove);
          const reenter = condition("reenter", "대체 고객 신규 발주 확인");
          const ev = emit(
            thesis,
            "thesis.changed",
            {
              thesis,
              cycle: c,
              goal: confirm.field,
              state: "watch",
              horizon,
              basket: [t],
              cohort: hash(peers),
              snapshot: c,
              paths: [c],
              claims,
              counter,
              confirm,
              invalidate,
              reenter,
              expiresMs: expires,
              reviewer,
              firstVisibleMs: null,
            },
            time,
            [reviewed],
            a.id,
          );
          db.prepare("INSERT INTO thesis VALUES(?,?,?,?,?,NULL,?)").run(
            thesis,
            c,
            horizon,
            hash([t]),
            hash(confirm),
            expires,
          );
          db.prepare("INSERT INTO thesis_version VALUES(?,?,1,?,'watch')").run(ev, thesis, c);
          for (const item of [confirm, invalidate, reenter])
            db.prepare("INSERT INTO premise VALUES(?,?,?,?,'open',?)").run(
              item.id,
              ev,
              t,
              expires,
              JSON.stringify(item),
            );
        }
      }
      for (const row of rows.filter((x) => x.kind === "challenge")) {
        const ref = sourceRefs.get(row.event.id);
        if (!ref) throw Error("correction source missing");
        const changes = db
          .prepare(
            "SELECT p.id FROM premise p JOIN thesis_version v ON p.version=v.event JOIN thesis h ON v.thesis=h.id WHERE h.cycle=?",
          )
          .all(row.topic);
        for (const p of changes) {
          emit(
            `correct-${row.event.id}-${p.id}`,
            "condition.checked",
            { condition: String(p.id), result: "missing", refs: [ref], nextMs: time + dayMs },
            time,
            [ref],
            row.event.id,
          );
          db.prepare("UPDATE premise SET state='review' WHERE id=?").run(String(p.id));
        }
      }
    }
    // Post-replay model notes use projection time, never a historical publication time.
    for (const note of notes) {
      const at = Date.now();
      const matches = note.rows.flatMap((x) => {
        const c = sourceRefs.get(x.id);
        return c ? [{ ...x, c }] : [];
      });
      const first = matches[0];
      if (!first) continue;
      const key = `model-${note.key}`;
      const claims = matches.map((x) => ({
        statement: Object.values(x.answer).slice(1).join(" ").slice(0, 250),
        kind: "inference" as const,
        refs: [`src-${x.id}`],
      }));
      const ev = emit(
        key,
        "research.completed",
        {
          run: key,
          snapshot: key,
          role: note.role,
          claims,
          counter: { statement: "사후 검토 전용", kind: "unknown", refs: [] },
          next: [],
          inputTokens: note.usage.inputTokens,
          outputTokens: note.usage.outputTokens,
        },
        at,
        matches.map((x) => `src-${x.id}`),
        run,
      );
      const refs = matches.map((x) => `src-${x.id}`);
      db.prepare("INSERT INTO snapshot VALUES(?,?,(SELECT max(seq) FROM journal),'audit',?,?,?)").run(
        key,
        at,
        hash(peers),
        run,
        JSON.stringify({ refs }),
      );
      for (const x of new Set(refs)) db.prepare("INSERT INTO snapshot_ref VALUES(?,?)").run(key, x);
      db.prepare("INSERT INTO research_run VALUES(?,?,?,?,?,?,12000,?,?,?)").run(
        key,
        key,
        note.role,
        note.model,
        note.key,
        ev,
        note.usage.inputTokens + note.usage.outputTokens,
        new Date(at).toISOString().slice(0, 10),
        at,
      );
    }
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw Error("invalid projection");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
