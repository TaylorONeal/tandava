import { test } from "vitest";
import assert from "node:assert/strict";
import { capacityReview, classTime } from "./capacityReview.ts";

const now = Date.parse("2026-03-08T05:00:00Z");
const hour = 3_600_000;
const row = (id: string, hours: number, capacity: number | null = 10, booked = 10, waitlisted = 0) => ({
  id, starts_at: new Date(now + hours * hour).toISOString(), is_cancelled: false,
  class_name: "Flow", timezone: "America/New_York", capacity, booked, waitlisted,
});

test("orders by start, then waitlist size and id, with one entry per occurrence", () => {
  const first = row("first", 1);
  const rows = [row("b", 2), row("a", 2), row("c", 2, null, 0, 2), first, first];
  assert.deepEqual(capacityReview(rows, now).map(r => r.id), ["first", "c", "a", "b"]);
});

test("skips started, cancelled, invalid and out-of-window classes", () => {
  const cancelled = { ...row("cancelled", 2), is_cancelled: true, followup_outstanding: 1 };
  assert.deepEqual(capacityReview([
    cancelled, row("past", -1), row("starting", 0), row("end", 14 * 24),
    { ...row("invalid", 1), starts_at: "invalid" },
  ], now), []);
});

test("only affirmative demand qualifies, including exactly at capacity", () => {
  const rows = [
    row("missing", 1, null), row("zero", 1, 0), row("negative", 1, -1),
    row("empty", 1, 10, 0), row("below", 2, 10, 9), row("exact", 3),
    row("over", 4, 10, 11), row("waiting", 5, 0, 0, 1),
  ];
  const result = capacityReview(rows, now);
  assert.deepEqual(result.map(r => r.id), ["exact", "over", "waiting"]);
  assert.equal(result[2].capacity, null);
});

test("formats studio time on both sides of DST and labels UTC fallback", () => {
  assert.match(classTime(row("before", 1)), /1:00 AM EST/);
  assert.match(classTime(row("after", 2)), /3:00 AM EDT/);
  for (const timezone of [null, "invalid"]) {
    assert.match(classTime({ ...row("fallback", 2), timezone }), /7:00 AM UTC/);
  }
});
