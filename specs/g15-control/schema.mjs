import { z } from "zod";

const text = z.string();
// changes를 먼저 쓰게 해 사건 선택, 기업 확장, 선별을 따로 채점한다.
export const response = z.strictObject({
  changes: z.array(
    z.strictObject({
      items: z.array(z.number().int()),
      change: text,
      constraint: text,
    }),
  ),
  ideas: z.array(
    z.strictObject({
      symbol: text,
      company: text,
      product: text,
      horizon: z.enum(["rotation", "growth"]),
      role: z.enum(["candidate", "comparisonOnly", "lead", "rejected"]),
      items: z.array(z.number().int()),
      before: text,
      surprise: text,
      capture: text,
      remaining: text,
      invalid: text,
      reason: text,
    }),
  ),
  abstain: text,
});
