// Deliberately small DB probe. Only the records required for these constraints are seeded.
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function append(db: DatabaseSync, id: string, kind: string, at: number, body: object = {}) {
  db.prepare(
    "INSERT INTO journal(id,kind,schema_version,stream,revision,idem,trace,parents,received_ms,available_ms,recorded_ms,source_ref,rights,digest,payload) VALUES(?,?,1,?,1,?,'test','[]',?,?,?,'fixture','private','test',?)",
  ).run(id, kind, id, id, at, at, at, JSON.stringify(body));
}
function prepare(db: DatabaseSync, epoch: number) {
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  append(db, "quote", "market.sample", 1);
  db.exec(`
 INSERT INTO snapshot VALUES('snap',1,1,'XNYS','u','p','{}');
 INSERT INTO snapshot_ref VALUES('snap','quote');
 INSERT INTO narrative VALUES('n','quote');
 INSERT INTO cycle VALUES('c','n',NULL,'quote');
 INSERT INTO thesis VALUES('rot','c','rotation','b','g',1,500),('long','c','growth','b','g',1,900);
 INSERT INTO experiment VALUES('e',0,1,'policy','{}');
 INSERT INTO account(id,experiment,arm,cash_micro) VALUES('acct','e','B',0);
 INSERT INTO entity VALUES('i','instrument');
 INSERT INTO market_sample VALUES('quote','i',1,'raw','open',100,1000,NULL,'open');
 INSERT INTO holding VALUES('acct','i','rot',40,40,4000),('acct','i','long',60,0,6000);
 `);
  db.prepare("UPDATE authority SET epoch=?,halted=0").run(epoch);
  db.prepare("INSERT INTO paper_order VALUES('o','acct','i','sell','accepted',40,0,?,0,0,0,100)").run(epoch);
}
function entry(db: DatabaseSync, epoch: number, id: string, qty: number) {
  const f = `f/${id}`,
    p = `p/${id}`;
  append(db, f, "paper.filled", 2, {
    epoch,
    order: "o",
    venue: "paper-daily",
    executionId: id,
    qty,
    priceEvent: "quote",
    priceMicro: 100,
    feeMicro: 0,
  });
  db.prepare("INSERT INTO fill VALUES(?,'o','paper-daily',?,'quote',?,100,0)").run(f, id, qty);
  append(db, p, "ledger.posted", 2, {
    cause: f,
    account: "acct",
    instrument: "i",
    thesis: "rot",
    cashDeltaMicro: 100 * qty,
    qtyDelta: -qty,
    state: "reduced",
  });
  db.prepare("INSERT INTO posting VALUES(?,1,'acct','i','rot',?,?)").run(p, qty * 100, -qty);
  db.prepare(
    "UPDATE holding SET qty=qty-?,reserved=reserved-?,cost_micro=cost_micro-? WHERE thesis='rot'",
  ).run(qty, qty, qty * 100);
  db.prepare("UPDATE account SET cash_micro=cash_micro+?,revision=revision+1").run(qty * 100);
  db.prepare("UPDATE paper_order SET status='partial',filled=filled+?,account_rev=account_rev+1").run(qty);
}
export function checkRecovery(x: {
  epoch: number;
  execution: string;
  qty: number;
  attempts: [number, string][];
}) {
  const dir = mkdtempSync(join(tmpdir(), "investing-spec-"));
  const path = join(dir, "paper.sqlite");
  let db = new DatabaseSync(path);
  try {
    prepare(db, x.epoch);
    for (const mutation of [
      "UPDATE authority SET risk_rev=1",
      "UPDATE authority SET halted=1",
      "UPDATE account SET revision=2",
      "UPDATE paper_order SET accepted_ms=1",
      "UPDATE authority SET epoch=epoch+1",
      "UPDATE market_sample SET state='halted'",
      "UPDATE market_sample SET basis='adjusted'",
      "UPDATE paper_order SET expires_ms=2",
    ]) {
      db.exec("BEGIN IMMEDIATE");
      db.exec(mutation);
      assert.throws(() => entry(db, x.epoch, x.execution, x.qty), /fill rejected/);
      db.exec("ROLLBACK");
    }
    assert.equal(db.prepare("SELECT count(*) AS n FROM fill").get()?.n, 0);
    const status: string[] = [];
    for (const [i, [epoch, id]] of x.attempts.entries()) {
      if (i === 1) {
        db.close();
        db = new DatabaseSync(path);
        db.exec("PRAGMA foreign_keys=ON; UPDATE authority SET epoch=epoch+1");
      }
      db.exec("BEGIN IMMEDIATE");
      if (db.prepare("SELECT epoch FROM authority").get()?.epoch !== epoch) status.push("old_epoch");
      else if (db.prepare("SELECT 1 FROM fill WHERE venue='paper-daily' AND execution_id=?").get(id))
        status.push("duplicate");
      else {
        entry(db, epoch, id, x.qty);
        status.push("posted");
      }
      db.exec("COMMIT");
    }
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.equal(db.prepare("SELECT qty FROM holding WHERE thesis='long'").get()?.qty, 60);
    assert.equal(db.prepare("SELECT qty FROM inventory").get()?.qty, 100 - x.qty);
    assert.equal(db.prepare("SELECT reserved FROM inventory").get()?.reserved, 40 - x.qty);
    assert.equal(db.prepare("SELECT cash_micro FROM account").get()?.cash_micro, 100 * x.qty);
    assert.throws(
      () => db.prepare("INSERT INTO snapshot_ref VALUES('snap',?)").run(`f/${x.execution}`),
      /future observation/,
    );
    for (const t of ["journal", "posting", "fill", "experiment", "snapshot", "snapshot_ref"])
      assert.throws(() => db.exec(`DELETE FROM ${t}`), /immutable/);
    return { settled: db.prepare("SELECT -sum(qty_delta) AS qty FROM posting").get()?.qty, status };
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
