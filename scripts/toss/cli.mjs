import { readToss, TossError } from "./read.mjs";
import { vault } from "./vault.mjs";

const args = process.argv.slice(2);
try {
  if (args.length === 1 && args[0] === "setup") throw Error("Setup disabled in development");
  else console.table(await readToss(args, vault));
} catch (error) {
  console.error(
    error instanceof TossError ? error.message : "연결 실패. 네트워크와 키체인 상태를 확인하세요.",
  );
  process.exitCode = 1;
}
