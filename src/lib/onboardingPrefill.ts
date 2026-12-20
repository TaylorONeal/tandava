/**
 * Pre-fill for the studio setup wizard, carried in from a partner tool.
 *
 * StudioGoUp (free studio tools that share Tandava's login) links a studio owner to
 *   /auth/register?intent=studio&next=/manage/onboarding?from=studiogoup&studio_name=...
 * The pre-fill rides inside `next`, so it survives sign-up the same way any return path
 * does (see authReturn.ts): the `?next=` param, the emailed confirmation link and the
 * Google redirect. A second copy is stashed here for a day, so an owner who confirms
 * their email and comes back later on the same browser still finds it.
 *
 * Everything in these params is untrusted. Each value is cleaned (control and bidi
 * characters dropped, whitespace collapsed), capped in length, and only ever shown as
 * text in form fields the owner can edit or clear. Nothing is saved until the owner
 * presses Save on a wizard step.
 *
 * Params (inside `next`): from=studiogoup, studio_name, location (repeated, up to 10),
 * time_zone (IANA), platform (mindbody|arketa|momence|other). `locations` (a count) is
 * ignored because it is derived from `location`.
 */

export const PREFILL_SOURCE = "studiogoup";
export const PREFILL_KEYS = ["from", "studio_name", "location", "locations", "time_zone", "platform"] as const;

const MAX_TEXT = 80;
const MAX_RAW = 512;
const MAX_LOCATIONS = 10;
const STASH_KEY = "tandava.onboardingPrefill";
const STASH_TTL_MS = 24 * 60 * 60 * 1000;

export type PrefillPlatform = "mindbody" | "arketa" | "momence" | "other";
const PLATFORMS: readonly PrefillPlatform[] = ["mindbody", "arketa", "momence", "other"];

export const PLATFORM_LABELS: Record<Exclude<PrefillPlatform, "other">, string> = {
  mindbody: "Mindbody",
  arketa: "Arketa",
  momence: "Momence",
};

/** Platforms the Import tool already reads, by its own source id. */
const IMPORT_SOURCES: Partial<Record<PrefillPlatform, string>> = { mindbody: "mindbody", arketa: "arketa", momence: "momence" };

export interface OnboardingPrefill {
  source: typeof PREFILL_SOURCE;
  studioName: string | null;
  locations: string[];
  timeZone: string | null;
  platform: PrefillPlatform | null;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isHidden(code: number): boolean {
  return (
    code <= 0x1f || (code >= 0x7f && code <= 0x9f) || // C0, DEL, C1
    (code >= 0x200b && code <= 0x200f) || // zero-width, LRM/RLM
    (code >= 0x202a && code <= 0x202e) || // bidi embeddings and overrides
    (code >= 0x2066 && code <= 0x2069) || // bidi isolates
    code === 0xfeff
  );
}

/** Plain text, one line, at most 80 characters. Empty when nothing usable is left. */
export function cleanText(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_RAW) return "";
  const visible = [...raw].map((ch) => (isHidden(ch.codePointAt(0) ?? 0) ? " " : ch)).join("");
  return [...visible.replace(/\s+/g, " ").trim()].slice(0, MAX_TEXT).join("").trim();
}

const ZONE_SHAPE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;

/** A real IANA zone name this runtime knows, or null. */
export function cleanTimeZone(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 64 || !ZONE_SHAPE.test(raw)) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return null;
  }
}

/**
 * The pre-fill in a query string, or null when the link is not from a known source or
 * carries nothing usable. Never throws.
 */
export function parseOnboardingPrefill(params: URLSearchParams): OnboardingPrefill | null {
  if (params.get("from") !== PREFILL_SOURCE) return null;
  const studioName = cleanText(params.get("studio_name")) || null;
  const locations = [...new Set(params.getAll("location").slice(0, MAX_LOCATIONS * 3).map(cleanText).filter(Boolean))]
    .slice(0, MAX_LOCATIONS);
  const timeZone = cleanTimeZone(params.get("time_zone"));
  const rawPlatform = params.get("platform");
  const platform = PLATFORMS.find((p) => p === rawPlatform) ?? null;
  if (!studioName && locations.length === 0 && !timeZone && !platform) return null;
  return { source: PREFILL_SOURCE, studioName, locations, timeZone, platform };
}

/** The pre-fill inside a same-site path such as `/manage/onboarding?from=...`. */
export function prefillFromPath(path: string | null | undefined): OnboardingPrefill | null {
  if (!path || !path.startsWith("/manage/onboarding?")) return null;
  try {
    return parseOnboardingPrefill(new URL(path, "https://tandava.invalid").searchParams);
  } catch {
    return null;
  }
}

/** A copy of the params with the pre-fill removed, so a reload does not apply it again. */
export function withoutPrefillParams(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(params);
  for (const k of PREFILL_KEYS) out.delete(k);
  return out;
}

/** Re-checks a stored value with the same rules as the URL, so a tampered stash is harmless. */
export function prefillFromStored(value: unknown): OnboardingPrefill | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<OnboardingPrefill>;
  const q = new URLSearchParams();
  q.set("from", String(v.source ?? ""));
  if (typeof v.studioName === "string") q.set("studio_name", v.studioName);
  if (Array.isArray(v.locations)) for (const l of v.locations) if (typeof l === "string") q.append("location", l);
  if (typeof v.timeZone === "string") q.set("time_zone", v.timeZone);
  if (typeof v.platform === "string") q.set("platform", v.platform);
  return parseOnboardingPrefill(q);
}

export function stashPrefill(p: OnboardingPrefill | null, storage: StorageLike | null = defaultStorage(), now = Date.now()): void {
  if (!p || !storage) return;
  try {
    storage.setItem(STASH_KEY, JSON.stringify({ prefill: p, at: now }));
  } catch {
    /* storage full or blocked: the URL still carries it */
  }
}

/** The stashed pre-fill if it is under a day old and still valid. Does not remove it. */
export function readStashedPrefill(storage: StorageLike | null = defaultStorage(), now = Date.now()): OnboardingPrefill | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STASH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { prefill?: unknown; at?: unknown };
    if (typeof parsed.at !== "number" || now - parsed.at > STASH_TTL_MS || parsed.at > now + 60_000) {
      storage.removeItem(STASH_KEY);
      return null;
    }
    return prefillFromStored(parsed.prefill);
  } catch {
    return null;
  }
}

export function clearStashedPrefill(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(STASH_KEY);
  } catch {
    /* best effort */
  }
}

/** Wizard field keys the pre-fill can fill. */
export type PrefillField = "studioName" | "timezone" | "locationName";

/**
 * Fills wizard fields from the pre-fill. A field is filled only when it is empty, or
 * (for the time zone) when the owner has not chosen one yet. Returns the new fields and
 * which keys were filled, so the wizard can say so and offer to clear them.
 */
export function applyPrefill(
  fields: Record<string, string>,
  p: OnboardingPrefill,
  ownerChose: ReadonlySet<string> = new Set(),
): { fields: Record<string, string>; filled: PrefillField[] } {
  const out = { ...fields };
  const filled: PrefillField[] = [];
  if (p.studioName && !(out.studioName ?? "").trim()) {
    out.studioName = p.studioName;
    filled.push("studioName");
  }
  if (p.timeZone && !ownerChose.has("timezone")) {
    out.timezone = p.timeZone;
    filled.push("timezone");
  }
  if (p.locations[0] && !(out.locationName ?? "").trim()) {
    out.locationName = p.locations[0];
    filled.push("locationName");
  }
  return { fields: out, filled };
}

/** Puts the filled fields back to the wizard's own defaults. Fields the owner has since edited are left alone. */
export function clearPrefill(
  fields: Record<string, string>,
  p: OnboardingPrefill,
  filled: readonly PrefillField[],
  defaults: { timezone: string },
): Record<string, string> {
  const out = { ...fields };
  if (filled.includes("studioName") && out.studioName === p.studioName) out.studioName = "";
  if (filled.includes("timezone") && out.timezone === p.timeZone) out.timezone = defaults.timezone;
  if (filled.includes("locationName") && out.locationName === p.locations[0]) out.locationName = "";
  return out;
}

/** The Import tool's link, opened on the owner's platform when the tool reads it. */
export function importHref(p: OnboardingPrefill | null): string {
  const source = p?.platform ? IMPORT_SOURCES[p.platform] : undefined;
  return source ? `/manage/import?source=${source}` : "/manage/import";
}

export function platformLabel(p: OnboardingPrefill | null): string | null {
  return p?.platform && p.platform !== "other" ? PLATFORM_LABELS[p.platform] : null;
}
