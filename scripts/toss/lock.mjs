import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";

// SQLite releases this process lock even after a crash. No secrets enter the file.
export async function withTokenLock(work) {
  const dir = new URL("../../radar/state/", import.meta.url);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(new URL("toss-lock.sqlite", dir));
  try {
    const deadline = Date.now() + 45000;
    for (;;) {
      try {
        db.exec("BEGIN IMMEDIATE");
        break;
      } catch (e) {
        if (e.errcode !== 5 || Date.now() >= deadline) throw e;
        await pause(100);
      }
    }
    return await work();
  } finally {
    db.close();
  }
}
