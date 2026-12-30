import type { UpcomingClass } from "./backend/types";

export const REVIEW_DAYS = 14;

type ReviewClass = Pick<UpcomingClass,
  "id" | "class_name" | "starts_at" | "timezone" | "is_cancelled" | "booked" | "waitlisted"
> & { capacity: number | null };

export function capacityReview(classes: readonly ReviewClass[], now: number) {
  const until = now + REVIEW_DAYS * 86_400_000;
  const matches = new Map<string, ReviewClass>();
  for (const row of classes) {
    const start = Date.parse(row.starts_at);
    if (row.is_cancelled || !(start > now && start < until) || matches.has(row.id)) continue;

    const capacity = row.capacity && Number.isSafeInteger(row.capacity) && row.capacity > 0
      ? row.capacity : null;
    // Missing booking rows can look like zero. Only use positive evidence.
    if (row.waitlisted > 0 || (capacity !== null && row.booked >= capacity)) {
      matches.set(row.id, { ...row, capacity });
    }
  }
  return [...matches.values()].sort((a, b) =>
    Date.parse(a.starts_at) - Date.parse(b.starts_at)
    || b.waitlisted - a.waitlisted || a.id.localeCompare(b.id)
  );
}

export function classTime({ starts_at, timezone }: ReviewClass) {
  const format = (timeZone: string) => new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(new Date(starts_at));
  try {
    return format(timezone || "UTC");
  } catch {
    return format("UTC");
  }
}
