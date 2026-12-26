-- G0 v1. Empty private database only. All instants are UTC epoch ms.
PRAGMA foreign_keys=ON;
BEGIN IMMEDIATE;
CREATE TABLE migration(version INTEGER PRIMARY KEY, applied_ms INTEGER NOT NULL) STRICT;
INSERT INTO migration VALUES(1,unixepoch()*1000);
CREATE TABLE authority(singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch INTEGER NOT NULL CHECK(epoch>0),
 risk_rev INTEGER NOT NULL CHECK(risk_rev>=0), halted INTEGER NOT NULL CHECK(halted IN(0,1))) STRICT;
INSERT INTO authority VALUES(1,1,0,1);

-- Immutable message journal. Projections and queued delivery share the commit.
CREATE TABLE journal(
 seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,kind TEXT NOT NULL,schema_version INTEGER NOT NULL CHECK(schema_version=1),
 stream TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),idem TEXT NOT NULL UNIQUE,
 trace TEXT NOT NULL,parents TEXT NOT NULL CHECK(json_type(parents)='array'),
 occurred_ms INTEGER,published_ms INTEGER,received_ms INTEGER NOT NULL,available_ms INTEGER NOT NULL,recorded_ms INTEGER NOT NULL,
 source_ref TEXT NOT NULL,rights TEXT NOT NULL CHECK(rights IN('private','aggregate','public')),
 digest TEXT NOT NULL,payload TEXT NOT NULL CHECK(json_type(payload)='object'),
 UNIQUE(stream,revision), CHECK(available_ms>=received_ms AND (published_ms IS NULL OR available_ms>=published_ms)),
 CHECK(recorded_ms>=received_ms)) STRICT;
CREATE TRIGGER keep_event BEFORE UPDATE ON journal BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER no_drop_event BEFORE DELETE ON journal BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE INDEX trace_order ON journal(trace,seq);
CREATE INDEX asof_events ON journal(stream,available_ms DESC,seq DESC);
CREATE TABLE job(event TEXT REFERENCES journal(id),consumer TEXT,rule TEXT,priority INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN('ready','leased','done','dead')),lease_until INTEGER,owner_epoch INTEGER,
 due_ms INTEGER NOT NULL,attempt INTEGER NOT NULL DEFAULT 0,last_error TEXT,PRIMARY KEY(event,consumer,rule),
 CHECK(state!='leased' OR (lease_until IS NOT NULL AND owner_epoch IS NOT NULL))) STRICT;
CREATE INDEX ready_queue ON job(state,priority,due_ms);
CREATE INDEX lease_recovery ON job(state,lease_until);
CREATE TABLE delivery(event TEXT REFERENCES journal(id), channel TEXT,external_id TEXT,
 state TEXT NOT NULL CHECK(state IN('pending','sent','ack','unknown','dead')),sent_ms INTEGER,ack_ms INTEGER,
 PRIMARY KEY(event,channel)) STRICT;
CREATE TABLE quarantine(id INTEGER PRIMARY KEY,idem TEXT NOT NULL,digest TEXT NOT NULL,reason TEXT NOT NULL,at_ms INTEGER NOT NULL) STRICT;
CREATE TABLE source(id TEXT PRIMARY KEY,policy_rev INTEGER NOT NULL,allow_store INTEGER NOT NULL CHECK(allow_store IN(0,1)),
 allow_model INTEGER NOT NULL CHECK(allow_model IN(0,1)),allow_public INTEGER NOT NULL CHECK(allow_public IN(0,1)),
 stale_after_ms INTEGER NOT NULL CHECK(stale_after_ms>0),cursor TEXT,last_ok_ms INTEGER,gap_since_ms INTEGER) STRICT;
CREATE TABLE observation(event TEXT PRIMARY KEY REFERENCES journal(id),source TEXT NOT NULL REFERENCES source(id),
 external_id TEXT NOT NULL,source_rev TEXT NOT NULL,origin TEXT NOT NULL,precision TEXT NOT NULL CHECK(precision IN('day','instant','unknown')),
 use_for TEXT NOT NULL CHECK(use_for IN('alert','research')),supersedes TEXT REFERENCES observation(event),
 UNIQUE(source,external_id,source_rev)) STRICT;
CREATE INDEX independent_evidence ON observation(origin,source);
CREATE TABLE entity(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('issuer','instrument','product','process','site','policy','industry','resource'))) STRICT;
CREATE TABLE listing(event TEXT PRIMARY KEY REFERENCES journal(id),instrument TEXT NOT NULL REFERENCES entity(id),issuer TEXT NOT NULL REFERENCES entity(id),
 venue TEXT NOT NULL,ticker TEXT NOT NULL,valid_from INTEGER NOT NULL,valid_until INTEGER,CHECK(valid_until IS NULL OR valid_until>valid_from)) STRICT;
CREATE INDEX ticker_history ON listing(venue,ticker,valid_from DESC);
CREATE TABLE session(calendar TEXT,day TEXT,open_ms INTEGER NOT NULL,close_ms INTEGER NOT NULL,PRIMARY KEY(calendar,day),CHECK(open_ms<close_ms)) STRICT;
CREATE TABLE market_sample(event TEXT PRIMARY KEY REFERENCES journal(id),instrument TEXT NOT NULL REFERENCES entity(id),asof_ms INTEGER NOT NULL,
 basis TEXT NOT NULL CHECK(basis IN('raw','adjusted')),field TEXT NOT NULL CHECK(field IN('open','close','bid','ask','trade')),price_micro INTEGER NOT NULL CHECK(price_micro>0),volume INTEGER CHECK(volume>=0),size INTEGER CHECK(size>=0),
 state TEXT NOT NULL CHECK(state IN('open','closed','halted','delisted'))) STRICT;
CREATE INDEX quote_history ON market_sample(instrument,basis,field,asof_ms DESC);
CREATE TABLE corporate_action(event TEXT PRIMARY KEY REFERENCES journal(id),instrument TEXT NOT NULL REFERENCES entity(id),
 action_key TEXT NOT NULL,effective_ms INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN('split','dividend','rename','delist'))) STRICT;
CREATE INDEX action_timeline ON corporate_action(instrument,effective_ms);

-- Research identity is stable across stories, listing changes and revisions.
CREATE TABLE incident(id TEXT PRIMARY KEY,first_event TEXT NOT NULL REFERENCES journal(id)) STRICT;
CREATE TABLE incident_evidence(incident TEXT REFERENCES incident(id),evidence TEXT REFERENCES observation(event),PRIMARY KEY(incident,evidence)) STRICT;
CREATE TABLE narrative(id TEXT PRIMARY KEY,created_event TEXT NOT NULL REFERENCES journal(id)) STRICT;
CREATE TABLE cycle(id TEXT PRIMARY KEY,narrative TEXT NOT NULL REFERENCES narrative(id),predecessor TEXT REFERENCES cycle(id),
 opened_event TEXT NOT NULL REFERENCES journal(id),UNIQUE(narrative,opened_event)) STRICT;
CREATE TABLE cycle_incident(cycle TEXT REFERENCES cycle(id),incident TEXT REFERENCES incident(id),PRIMARY KEY(cycle,incident)) STRICT;
CREATE TABLE relation(event TEXT PRIMARY KEY REFERENCES journal(id),edge TEXT NOT NULL,src TEXT NOT NULL REFERENCES entity(id),
 dst TEXT NOT NULL REFERENCES entity(id),kind TEXT NOT NULL,valid_from INTEGER NOT NULL,valid_until INTEGER,review_ms INTEGER NOT NULL,
 CHECK(src<>dst AND (valid_until IS NULL OR valid_until>valid_from))) STRICT;
CREATE INDEX forward_edges ON relation(src,kind,valid_from);
CREATE INDEX reverse_edges ON relation(dst,kind,valid_from);
CREATE TABLE support(edge_event TEXT REFERENCES relation(event),evidence TEXT REFERENCES observation(event),
 stance TEXT CHECK(stance IN('for','against')),PRIMARY KEY(edge_event,evidence,stance)) STRICT;
CREATE TABLE path_edge(cycle TEXT REFERENCES cycle(id),path TEXT,step INTEGER CHECK(step>=0),edge_event TEXT NOT NULL REFERENCES relation(event),
 required INTEGER NOT NULL CHECK(required IN(0,1)),PRIMARY KEY(cycle,path,step),UNIQUE(cycle,path,edge_event)) STRICT;
CREATE INDEX impacted_path ON path_edge(edge_event,cycle,path);
CREATE TABLE candidate(event TEXT PRIMARY KEY REFERENCES journal(id),cycle TEXT NOT NULL REFERENCES cycle(id),entity TEXT NOT NULL REFERENCES entity(id),
 route TEXT NOT NULL,reason TEXT NOT NULL,eligible INTEGER NOT NULL CHECK(eligible IN(0,1))) STRICT;
CREATE TABLE snapshot(id TEXT PRIMARY KEY,cutoff_ms INTEGER NOT NULL,max_seq INTEGER NOT NULL,calendar TEXT NOT NULL,
 universe_hash TEXT NOT NULL,config_hash TEXT NOT NULL,manifest TEXT NOT NULL CHECK(json_valid(manifest))) STRICT;
CREATE TABLE snapshot_ref(snapshot TEXT REFERENCES snapshot(id),event TEXT REFERENCES journal(id),PRIMARY KEY(snapshot,event)) STRICT;
CREATE TRIGGER snapshot_time BEFORE INSERT ON snapshot_ref WHEN NOT EXISTS
 (SELECT 1 FROM snapshot s JOIN journal j ON j.id=NEW.event WHERE s.id=NEW.snapshot AND j.seq<=s.max_seq
 AND max(j.available_ms,j.recorded_ms)<=s.cutoff_ms)
 BEGIN SELECT RAISE(ABORT,'future observation'); END;
CREATE TABLE research_run(id TEXT PRIMARY KEY,snapshot TEXT NOT NULL REFERENCES snapshot(id),role TEXT NOT NULL,model TEXT NOT NULL,
 prompt_hash TEXT NOT NULL,answer_event TEXT REFERENCES journal(id),reserved_tokens INTEGER NOT NULL CHECK(reserved_tokens>=0),
 actual_tokens INTEGER CHECK(actual_tokens>=0),budget_day TEXT NOT NULL,deadline_ms INTEGER NOT NULL) STRICT;
CREATE INDEX token_window ON research_run(budget_day,role);
CREATE TABLE thesis(id TEXT PRIMARY KEY,cycle TEXT NOT NULL REFERENCES cycle(id),horizon TEXT NOT NULL CHECK(horizon IN('rotation','growth')),
 basket_hash TEXT NOT NULL,goal_hash TEXT NOT NULL,first_visible_ms INTEGER,expires_ms INTEGER NOT NULL,
 CHECK(expires_ms>first_visible_ms),UNIQUE(cycle,horizon,basket_hash,goal_hash)) STRICT;
CREATE TABLE thesis_version(event TEXT PRIMARY KEY REFERENCES journal(id),thesis TEXT NOT NULL REFERENCES thesis(id),rev INTEGER NOT NULL,
 snapshot TEXT NOT NULL REFERENCES snapshot(id),status TEXT NOT NULL,UNIQUE(thesis,rev)) STRICT;
CREATE TABLE premise(id TEXT PRIMARY KEY,version TEXT NOT NULL REFERENCES thesis_version(event),scope TEXT NOT NULL,
 due_ms INTEGER NOT NULL,state TEXT NOT NULL,rule TEXT NOT NULL CHECK(json_valid(rule))) STRICT;
CREATE INDEX watch_due ON premise(state,due_ms);
CREATE INDEX watch_scope ON premise(scope,state);
CREATE TABLE feedback(event TEXT PRIMARY KEY REFERENCES journal(id),version TEXT NOT NULL REFERENCES thesis_version(event),response TEXT NOT NULL) STRICT;
CREATE TABLE restriction(id TEXT PRIMARY KEY,event TEXT UNIQUE NOT NULL REFERENCES journal(id),scope TEXT NOT NULL,
 state TEXT NOT NULL,limit_bps INTEGER CHECK(limit_bps BETWEEN 0 AND 10000),next_ms INTEGER NOT NULL) STRICT;
CREATE INDEX restrictions ON restriction(scope,state,next_ms);

-- Separate simulation accounts. No live venue or broker credentials.
CREATE TABLE experiment(id TEXT PRIMARY KEY,registered_ms INTEGER NOT NULL,starts_ms INTEGER NOT NULL,policy_hash TEXT NOT NULL,
 spec TEXT NOT NULL CHECK(json_type(spec)='object'),CHECK(starts_ms>=registered_ms)) STRICT;
CREATE TABLE account(id TEXT PRIMARY KEY,experiment TEXT NOT NULL REFERENCES experiment(id),
 arm TEXT NOT NULL CHECK(arm IN('A','B','C','D','spy','momentum','v2','random','hold','cash','reentry')),revision INTEGER NOT NULL DEFAULT 0,
 cash_micro INTEGER NOT NULL CHECK(cash_micro>=0),reserved_micro INTEGER NOT NULL DEFAULT 0 CHECK(reserved_micro>=0 AND reserved_micro<=cash_micro),
 UNIQUE(experiment,arm)) STRICT;
CREATE TABLE exposure(instrument TEXT REFERENCES entity(id),bucket TEXT,asof_event TEXT REFERENCES journal(id),
 weight_bps INTEGER NOT NULL CHECK(weight_bps BETWEEN 0 AND 10000),PRIMARY KEY(instrument,bucket,asof_event)) STRICT;
CREATE TABLE decision(id TEXT PRIMARY KEY REFERENCES journal(id),account TEXT NOT NULL REFERENCES account(id),snapshot TEXT NOT NULL REFERENCES snapshot(id),
 version TEXT NOT NULL REFERENCES thesis_version(event),account_rev INTEGER NOT NULL,risk_rev INTEGER NOT NULL,epoch INTEGER NOT NULL,
 valid_until INTEGER NOT NULL,target_bps INTEGER CHECK(target_bps BETWEEN 0 AND 10000),UNIQUE(id,account)) STRICT;
CREATE TABLE holding(account TEXT REFERENCES account(id),instrument TEXT REFERENCES entity(id),thesis TEXT REFERENCES thesis(id),
 qty INTEGER NOT NULL CHECK(qty>=0),reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND qty),
 cost_micro INTEGER NOT NULL CHECK(cost_micro>=0),PRIMARY KEY(account,instrument,thesis)) STRICT;
CREATE VIEW inventory AS SELECT account,instrument,sum(qty) qty,sum(reserved) reserved FROM holding GROUP BY account,instrument;
CREATE TABLE paper_order(id TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES account(id),instrument TEXT NOT NULL REFERENCES entity(id),
 side TEXT NOT NULL CHECK(side IN('buy','sell')),status TEXT NOT NULL CHECK(status IN('reserved','accepted','partial','filled','cancelled','expired','rejected')),
 qty INTEGER NOT NULL CHECK(qty>0),filled INTEGER NOT NULL DEFAULT 0 CHECK(filled BETWEEN 0 AND qty),
 epoch INTEGER NOT NULL,risk_rev INTEGER NOT NULL,account_rev INTEGER NOT NULL,accepted_ms INTEGER,expires_ms INTEGER NOT NULL,
 CHECK(accepted_ms IS NULL OR accepted_ms<expires_ms),UNIQUE(account,id)) STRICT;
CREATE UNIQUE INDEX one_open_order ON paper_order(account,instrument) WHERE status IN('reserved','accepted','partial');
CREATE TABLE allocation(account TEXT NOT NULL,order_id TEXT,decision TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),
 PRIMARY KEY(order_id,decision),FOREIGN KEY(account,order_id) REFERENCES paper_order(account,id),
 FOREIGN KEY(decision,account) REFERENCES decision(id,account)) STRICT;
CREATE TABLE fill(id TEXT PRIMARY KEY REFERENCES journal(id),order_id TEXT NOT NULL REFERENCES paper_order(id),
 venue TEXT NOT NULL CHECK(venue IN('paper-daily','paper-quotes')),execution_id TEXT NOT NULL,price_event TEXT NOT NULL REFERENCES market_sample(event),
 qty INTEGER NOT NULL CHECK(qty>0),price_micro INTEGER NOT NULL CHECK(price_micro>0),fee_micro INTEGER NOT NULL CHECK(fee_micro>=0),
 UNIQUE(venue,execution_id)) STRICT;
CREATE INDEX fills_by_order ON fill(order_id);
CREATE TABLE posting(event TEXT REFERENCES journal(id),line INTEGER,account TEXT NOT NULL REFERENCES account(id),
 instrument TEXT REFERENCES entity(id),thesis TEXT REFERENCES thesis(id),cash_delta_micro INTEGER NOT NULL,qty_delta INTEGER NOT NULL,
 PRIMARY KEY(event,line),CHECK(qty_delta=0 OR (instrument IS NOT NULL AND thesis IS NOT NULL))) STRICT;
CREATE INDEX account_history ON posting(account,event);
CREATE TABLE nav(account TEXT REFERENCES account(id),day TEXT,revision INTEGER,value_micro INTEGER NOT NULL,quality TEXT NOT NULL,
 snapshot TEXT NOT NULL REFERENCES snapshot(id),PRIMARY KEY(account,day,revision)) STRICT;
CREATE TABLE outcome(experiment TEXT REFERENCES experiment(id),subject TEXT,metric TEXT,window TEXT,revision INTEGER,
 event TEXT NOT NULL REFERENCES journal(id),value REAL,numerator INTEGER,denominator INTEGER,reason TEXT,
 PRIMARY KEY(experiment,subject,metric,window,revision),CHECK(value IS NOT NULL OR reason IS NOT NULL)) STRICT;
CREATE TABLE publication(channel TEXT,version INTEGER,snapshot TEXT NOT NULL REFERENCES snapshot(id),digest TEXT NOT NULL,created_ms INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN('draft','verified','sent','failed')),PRIMARY KEY(channel,version)) STRICT;
-- One writer transaction validates the quote and authority, posts all lines,
-- advances order/account revisions, and only then commits the batch.
CREATE TRIGGER fill_guard BEFORE INSERT ON fill WHEN NOT EXISTS (
 SELECT 1 FROM paper_order o JOIN account a ON a.id=o.account JOIN authority w ON w.singleton=1
 JOIN market_sample m ON m.event=NEW.price_event JOIN journal j ON j.id=NEW.id
 JOIN journal q ON q.id=m.event
 WHERE o.id=NEW.order_id AND o.status IN('accepted','partial')
 AND w.halted=0 AND o.epoch=w.epoch AND o.risk_rev=w.risk_rev AND o.account_rev=a.revision
 AND j.kind='paper.filled' AND json_extract(j.payload,'$.epoch')=w.epoch
 AND ((NEW.venue='paper-daily' AND m.field='open') OR (NEW.venue='paper-quotes' AND m.size>=NEW.qty AND m.field=CASE o.side WHEN 'buy' THEN 'ask' ELSE 'bid' END))
 AND m.asof_ms>o.accepted_ms AND q.kind='market.sample'
 AND json_extract(j.payload,'$.order')=o.id AND json_extract(j.payload,'$.venue')=NEW.venue
 AND json_extract(j.payload,'$.executionId')=NEW.execution_id AND json_extract(j.payload,'$.priceEvent')=NEW.price_event
 AND json_extract(j.payload,'$.qty')=NEW.qty AND json_extract(j.payload,'$.priceMicro')=NEW.price_micro
 AND json_extract(j.payload,'$.feeMicro')=NEW.fee_micro
 AND m.instrument=o.instrument AND m.basis='raw' AND m.state='open'
 AND max(q.recorded_ms,q.available_ms,m.asof_ms)<=j.recorded_ms AND j.recorded_ms<o.expires_ms
 AND o.filled+NEW.qty<=o.qty
 AND o.filled=(SELECT coalesce(sum(qty),0) FROM fill WHERE order_id=o.id))
 BEGIN SELECT RAISE(ABORT,'fill rejected'); END;

CREATE TRIGGER block_fill_update BEFORE UPDATE ON fill BEGIN SELECT RAISE(ABORT,'immutable fill'); END;
CREATE TRIGGER block_fill_delete BEFORE DELETE ON fill BEGIN SELECT RAISE(ABORT,'immutable fill'); END;
CREATE TRIGGER block_posting_update BEFORE UPDATE ON posting BEGIN SELECT RAISE(ABORT,'immutable posting'); END;
CREATE TRIGGER block_posting_delete BEFORE DELETE ON posting BEGIN SELECT RAISE(ABORT,'immutable posting'); END;
CREATE TRIGGER block_experiment_update BEFORE UPDATE ON experiment BEGIN SELECT RAISE(ABORT,'immutable experiment'); END;
CREATE TRIGGER block_experiment_delete BEFORE DELETE ON experiment BEGIN SELECT RAISE(ABORT,'immutable experiment'); END;
CREATE TRIGGER block_snapshot_update BEFORE UPDATE ON snapshot BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
CREATE TRIGGER block_snapshot_delete BEFORE DELETE ON snapshot BEGIN SELECT RAISE(ABORT,'immutable snapshot'); END;
CREATE TRIGGER block_snapshot_ref_update BEFORE UPDATE ON snapshot_ref BEGIN SELECT RAISE(ABORT,'immutable snapshot_ref'); END;
CREATE TRIGGER block_snapshot_ref_delete BEFORE DELETE ON snapshot_ref BEGIN SELECT RAISE(ABORT,'immutable snapshot_ref'); END;
COMMIT;
