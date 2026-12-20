import { describe, expect, it } from "vitest";
import {
  applyPrefill,
  cleanText,
  cleanTimeZone,
  clearPrefill,
  clearStashedPrefill,
  importHref,
  parseOnboardingPrefill,
  platformLabel,
  prefillFromPath,
  readStashedPrefill,
  stashPrefill,
  withoutPrefillParams,
  type OnboardingPrefill,
} from "./onboardingPrefill";
import { resolveAfterAuth, safeNext } from "./authReturn";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    raw: m,
  };
}

/** Exactly the link StudioGoUp's upgrade card builds. */
const NEXT =
  "/manage/onboarding?from=studiogoup&platform=mindbody&studio_name=Juniper+Yoga" +
  "&location=Main+Street&location=Riverside&locations=2&time_zone=America%2FChicago";
const SIGNUP = `/auth/register?intent=studio&next=${encodeURIComponent(NEXT)}&from=studiogoup&utm_source=studiogoup`;

const q = (s: string) => new URLSearchParams(s);

describe("parseOnboardingPrefill", () => {
  it("reads every field StudioGoUp sends", () => {
    expect(prefillFromPath(NEXT)).toEqual({
      source: "studiogoup",
      studioName: "Juniper Yoga",
      locations: ["Main Street", "Riverside"],
      timeZone: "America/Chicago",
      platform: "mindbody",
    });
  });

  it("ignores links that are not from a known source", () => {
    expect(parseOnboardingPrefill(q("studio_name=Juniper"))).toBeNull();
    expect(parseOnboardingPrefill(q("from=elsewhere&studio_name=Juniper"))).toBeNull();
  });

  it("returns null when nothing usable is left", () => {
    expect(parseOnboardingPrefill(q("from=studiogoup"))).toBeNull();
    expect(parseOnboardingPrefill(q("from=studiogoup&studio_name=%20%00%20&time_zone=Mars%2FBase&platform=evil"))).toBeNull();
  });

  it("treats markup as plain text and never decodes it into anything else", () => {
    const p = parseOnboardingPrefill(q(`from=studiogoup&studio_name=${encodeURIComponent('<img src=x onerror="alert(1)">')}`));
    // Kept verbatim as text: React renders it in an input value, never as HTML.
    expect(p?.studioName).toBe('<img src=x onerror="alert(1)">');
  });

  it("strips control, zero-width and bidi override characters and collapses whitespace", () => {
    const evil = `Ju\u0000ni\u202Eper\u200B\n\t Yoga\u2066`;
    expect(cleanText(evil)).toBe("Ju ni per Yoga");
  });

  it("caps text at 80 characters and drops absurdly long raw values", () => {
    expect([...cleanText("é".repeat(200))]).toHaveLength(80);
    expect(cleanText("a".repeat(513))).toBe("");
  });

  it("dedupes locations and keeps at most ten", () => {
    const many = Array.from({ length: 40 }, (_, i) => `location=Room+${i}`).join("&");
    const p = parseOnboardingPrefill(q(`from=studiogoup&location=Main&location=Main&${many}`));
    expect(p?.locations).toHaveLength(10);
    expect(p?.locations[0]).toBe("Main");
    expect(new Set(p?.locations).size).toBe(10);
  });

  it("accepts only real IANA time zones", () => {
    expect(cleanTimeZone("America/Chicago")).toBe("America/Chicago");
    expect(cleanTimeZone("America/Argentina/Buenos_Aires")).toBe("America/Argentina/Buenos_Aires");
    expect(cleanTimeZone("Mars/Olympus_Mons")).toBeNull();
    expect(cleanTimeZone("../../etc/passwd")).toBeNull();
    expect(cleanTimeZone("America/Chicago<script>")).toBeNull();
  });

  it("accepts only known platforms", () => {
    expect(parseOnboardingPrefill(q("from=studiogoup&platform=arketa"))?.platform).toBe("arketa");
    expect(parseOnboardingPrefill(q("from=studiogoup&studio_name=A&platform=javascript:x"))?.platform).toBeNull();
  });

  it("only reads the onboarding path", () => {
    expect(prefillFromPath("/s/oxatl?from=studiogoup&studio_name=A")).toBeNull();
    expect(prefillFromPath(null)).toBeNull();
  });
});

describe("the pre-fill survives sign-up", () => {
  it("the sign-up link's next is accepted by sign-up and carries the whole pre-fill", () => {
    const next = safeNext(new URL(SIGNUP, "https://tandavastudio.com").searchParams.get("next"));
    expect(next).toBe(NEXT);
    expect(prefillFromPath(next)?.studioName).toBe("Juniper Yoga");
  });

  it("the emailed confirmation link resumes in the wizard with the pre-fill", () => {
    // supabase.ts builds emailRedirectTo as /auth/callback?next=<encoded next>.
    const callback = new URL(`/auth/callback?next=${encodeURIComponent(NEXT)}`, "https://tandavastudio.com");
    const dest = resolveAfterAuth({ next: callback.searchParams.get("next"), storage: null });
    expect(prefillFromPath(dest)).toEqual(prefillFromPath(NEXT));
  });

  it("a day-long stash covers an owner who confirms later and opens setup without the link", () => {
    const s = memoryStorage();
    const t0 = 1_000_000;
    stashPrefill(prefillFromPath(NEXT), s, t0);
    expect(readStashedPrefill(s, t0 + 23 * 3600_000)?.locations).toEqual(["Main Street", "Riverside"]);
    expect(readStashedPrefill(s, t0 + 25 * 3600_000)).toBeNull();
    expect(s.raw.size).toBe(0);
  });

  it("a tampered stash is cleaned by the same rules as the link", () => {
    const s = memoryStorage();
    s.setItem("tandava.onboardingPrefill", JSON.stringify({
      at: 5,
      prefill: { source: "studiogoup", studioName: "A\u202Eb", locations: ["x".repeat(600), "Ok"], timeZone: "Nope/Zone", platform: "evil" },
    }));
    expect(readStashedPrefill(s, 10)).toEqual({ source: "studiogoup", studioName: "A b", locations: ["Ok"], timeZone: null, platform: null });
    s.setItem("tandava.onboardingPrefill", JSON.stringify({ at: 5, prefill: { source: "other", studioName: "A" } }));
    expect(readStashedPrefill(s, 10)).toBeNull();
    s.setItem("tandava.onboardingPrefill", "{not json");
    expect(readStashedPrefill(s, 10)).toBeNull();
    clearStashedPrefill(s);
    expect(s.raw.size).toBe(0);
  });

  it("removes only the pre-fill params from the wizard URL", () => {
    const out = withoutPrefillParams(q(`${NEXT.split("?")[1]}&stripe=return`));
    expect(out.toString()).toBe("stripe=return");
  });
});

describe("applyPrefill and clearPrefill", () => {
  const p = prefillFromPath(NEXT) as OnboardingPrefill;
  const defaults = { timezone: "UTC", currency: "USD" };

  it("fills empty fields and reports which", () => {
    const { fields, filled } = applyPrefill({ ...defaults }, p);
    expect(fields).toMatchObject({ studioName: "Juniper Yoga", timezone: "America/Chicago", locationName: "Main Street", currency: "USD" });
    expect(filled).toEqual(["studioName", "timezone", "locationName"]);
  });

  it("never overwrites what the owner already typed or chose", () => {
    const { fields, filled } = applyPrefill({ ...defaults, studioName: "My Own Name", locationName: "Downtown" }, p, new Set(["timezone"]));
    expect(fields.studioName).toBe("My Own Name");
    expect(fields.locationName).toBe("Downtown");
    expect(fields.timezone).toBe("UTC");
    expect(filled).toEqual([]);
  });

  it("clear puts filled fields back, but keeps the owner's later edits", () => {
    const { fields, filled } = applyPrefill({ ...defaults }, p);
    const edited = { ...fields, locationName: "Riverside Annex" };
    const cleared = clearPrefill(edited, p, filled, { timezone: "UTC" });
    expect(cleared).toMatchObject({ studioName: "", timezone: "UTC", locationName: "Riverside Annex" });
  });
});

describe("platform hints", () => {
  it("opens Import on a platform it reads, and names the platform", () => {
    const p = prefillFromPath(NEXT);
    expect(importHref(p)).toBe("/manage/import?source=mindbody");
    expect(platformLabel(p)).toBe("Mindbody");
    const momence = parseOnboardingPrefill(q("from=studiogoup&platform=momence"));
    expect(importHref(momence)).toBe("/manage/import?source=momence");
    expect(importHref(parseOnboardingPrefill(q("from=studiogoup&platform=other")))).toBe("/manage/import");
    expect(platformLabel(momence)).toBe("Momence");
    expect(platformLabel(parseOnboardingPrefill(q("from=studiogoup&platform=other")))).toBeNull();
    expect(importHref(null)).toBe("/manage/import");
  });
});
