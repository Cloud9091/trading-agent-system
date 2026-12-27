// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Only the compact change shape omits the entire destination and basis group.
// Let the regular validator reject partially malformed expanded changes.
function expandChange(change: unknown, price: unknown, date: unknown, previous?: unknown) {
  if (
    !record(change) ||
    ["to_value", "to_period", "basis", "adjustment", "field_states"].some((key) => Object.hasOwn(change, key))
  )
    return;
  const matchesClose =
    record(previous) &&
    Number.isFinite(previous.value) &&
    previous.value === change.from_value &&
    record(change.from_period) &&
    previous.date === change.from_period.end;
  change.to_value = price ?? null;
  change.to_period =
    typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? { start: date, end: date, kind: "calendar_day", label: date }
      : null;
  change.basis = matchesClose ? "previous_close" : "unknown";
  change.adjustment = null;
  change.field_states = {};
}

/** Normalize known wire variants in the parsed response before schema validation. */
export function normalizeResponse(path: string, body: unknown) {
  if (!record(body) || !Array.isArray(body.data)) return;
  if (path === "/v1/news") {
    for (const row of body.data) {
      if (!record(row) || "article_time" in row || "article_time_kind" in row) continue;
      // Keep available_at independent: callers enforce it as the observation cutoff.
      row.article_time = row.published_at ?? row.listed_at ?? row.available_at;
      row.article_time_kind =
        row.published_at != null
          ? "published"
          : row.listed_at != null
            ? "listed"
            : row.available_at != null
              ? "available"
              : null;
    }
  } else if (path === "/v1/markets/equity/summary") {
    if (record(body.breadth) && !("reason" in body.breadth)) body.breadth.reason = null;
    for (const row of body.data) {
      if (!record(row)) continue;
      const close = record(row.previous_close) ? row.previous_close : undefined;
      expandChange(row.change, row.price, row.session_date, close);
      expandChange(row.previous_change, close?.value, close?.date);
    }
  }
}
