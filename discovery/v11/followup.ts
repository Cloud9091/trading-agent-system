import { z } from "zod";
import { hash } from "../domain.ts";
import { type Card, diligenceAt, type Screen } from "./logic.ts";
import { axes } from "./types.ts";

// Business evidence is reviewed independently of ETF returns.
export const finding = z.strictObject({
  card: z.string().min(1),
  day: z.iso.date(),
  axis: z.enum([...axes, "attention", "risk"]),
  window: z.enum(["rotation", "growth"]),
  finding: z.enum(["supported", "challenged", "delayed", "unresolved"]),
  metric: z.string().trim().min(1),
  origin: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
});
export type Finding = z.infer<typeof finding>;
export function track(
  c: Card,
  days: string[],
  screen: Screen,
  corrections: { id: string; day: string }[],
  results: Finding[],
) {
  const i = days.indexOf(c.day);
  if (i < 0) throw Error("unknown day");
  const key = `${c.x.id}@${hash(c.topic).slice(0, 16)}`;
  const history = days.slice(i).flatMap((day) => {
    const prev = days[days.indexOf(day) - 1] ?? "";
    if (day !== c.day && !screen.proof.some((p) => p.observation === key && p.day > prev && p.day <= day))
      return [];
    return [{ day, issuers: diligenceAt(key, screen, day) }];
  });
  const confirmed = history.find((h) => h.issuers.some((issuer) => issuer.exposed))?.day ?? null;
  const correction = corrections.find((y) => y.id === c.x.id);
  const checks = [21, 42, 63, 126, 252].flatMap((n) =>
    c.horizons
      .filter((h) => (h.name === "rotation" ? n <= 63 : n >= 63))
      .map((h) => {
        const due = days[i + n] ?? null,
          asOf = due ?? days.at(-1) ?? c.day;
        const relevant = results.filter(
          (f) =>
            f.card === c.id &&
            f.window === h.name &&
            f.day > c.day &&
            f.day <= asOf &&
            f.origin !== c.x.origin &&
            f.url !== c.x.url,
        );
        const revised = !!correction && correction.day <= asOf;
        const values = [...axes, "attention", "risk"].map((axis) => {
          const refs = relevant.filter((f) => f.axis === axis);
          const states = new Set(refs.map((f) => f.finding));
          return {
            axis,
            result: revised
              ? "recheck"
              : states.size === 0
                ? due
                  ? "unknown"
                  : "pending"
                : states.size === 1
                  ? refs[0]?.finding
                  : "conflicting",
            refs,
          };
        });
        return { n, window: h.name, check: h.check, due, asOf, revised, values };
      }),
  );
  return { id: c.id, key, confirmed, history, checks };
}
