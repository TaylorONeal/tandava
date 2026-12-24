/**
 * The caller's address for rate-limit keys.
 *
 * A client can put anything at the front of x-forwarded-for, so the first hop
 * is not trustworthy. Use the edge's own headers first (cf-connecting-ip,
 * x-real-ip), then the last x-forwarded-for hop, which is the one our own
 * proxy appended. Returns "" when no address is known.
 */
export function clientIp(headers: Headers): string {
  const edge = headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim();
  if (edge) return edge;
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  return hops[hops.length - 1] ?? "";
}
