import { readFileSync } from "node:fs";
export const compareInstruction =
  "각 회사의 기존 기대와 새 사실을 비교해 가장 유력한 기업부터 적는다. 경쟁 대안과 판단을 바꿀 조건도 검토한다.";
export const roles = readFileSync(new URL("../prompts/roles.ko.md", import.meta.url), "utf8").trim();
export const withRoles = (text) => [text, compareInstruction, roles].join("\n");
