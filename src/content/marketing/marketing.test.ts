import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { isStudioAppLive, STUDIO_APP, studioAppAvailability } from "../../config/studioApp";
import {
  BETA_PRICE,
  COMING_LINE,
  COMPETITOR_PRICES_CHECKED,
  DECISION_ROUTES,
  homeContent,
  landingPageFor,
  LANDING_ROUTES,
  WEB_FEATURES,
} from "./pages";
import { homeLd, landingLd, studioAppLd } from "./schema";

const SITE = "https://tandavastudio.com";
const allText = (o: unknown) => JSON.stringify(o);

describe("studio app launch flag", () => {
  it("is live only when the flag says true", () => {
    expect(isStudioAppLive("true")).toBe(true);
    expect(isStudioAppLive(" TRUE ")).toBe(true);
    for (const v of [undefined, null, "", "false", "1", "yes"]) expect(isStudioAppLive(v)).toBe(false);
  });

  it("says coming soon until launch", () => {
    expect(studioAppAvailability(false)).toMatch(/coming soon/i);
    expect(studioAppAvailability(true)).not.toMatch(/coming soon/i);
  });

  it("only puts install links in structured data once live", () => {
    expect(studioAppLd(SITE, false)).not.toHaveProperty("installUrl");
    expect(studioAppLd(SITE, true)).toHaveProperty("installUrl");
  });
});

describe("store badges", () => {
  it("serves both from this site, so another host can't break the buttons", () => {
    for (const url of [STUDIO_APP.badgeUrl, STUDIO_APP.playBadgeUrl]) {
      expect(url).toMatch(/^\/badges\/[a-z-]+\.svg$/);
      expect(existsSync(`public${url}`)).toBe(true);
    }
  });

  it("names both stores once live, and never calls the app iPhone only", () => {
    expect(studioAppAvailability(true)).toBe("On the App Store and Google Play");
    const t = allText([homeContent(true), ...LANDING_ROUTES.map((r) => landingPageFor(r, true))]);
    expect(t).not.toMatch(/iphone only|iphone app|for iphone(?! and android)|your iphone/i);
    expect(studioAppLd(SITE, true)).toMatchObject({ operatingSystem: "iOS, Android" });
  });
});

describe("marketing copy", () => {
  const variants = [false, true].flatMap((live) => [
    homeContent(live),
    ...LANDING_ROUTES.map((r) => landingPageFor(r, live)),
  ]);

  it("has a page for every landing route", () => {
    for (const r of LANDING_ROUTES) expect(landingPageFor(r, false)?.route).toBe(r);
    expect(landingPageFor("/nope", false)).toBeUndefined();
  });

  it("uses no em dashes, only the beta price, and never names the method", () => {
    for (const v of variants) {
      const t = allText(v).split(BETA_PRICE.line).join("");
      expect(t).not.toContain("—");
      expect(t).not.toMatch(/\$\d/);
      expect(t).not.toMatch(/embodied flow/i);
    }
  });

  it("lists only live web features; demo-only ones appear as coming", () => {
    const live = WEB_FEATURES.join(" ").toLowerCase();
    for (const demoOnly of ["kiosk", "report", "workshop", "event"]) expect(live).not.toContain(demoOnly);
    expect(COMING_LINE).toMatch(/^Coming next: /);
  });

  it("always says the price is beta pricing and how to start", () => {
    expect(BETA_PRICE.line).toMatch(/^Beta pricing: \$\d+ a month per location/);
    expect(BETA_PRICE.contact).toContain("hello@purafieldstudio.com");
    const t = allText(homeContent(true));
    expect(t).toContain(BETA_PRICE.line);
    expect(t).toContain(BETA_PRICE.contact);
  });

  it("does not promise the app is downloadable before launch", () => {
    const t = allText([homeContent(false), ...LANDING_ROUTES.map((r) => landingPageFor(r, false))]);
    expect(t).not.toMatch(/download (it|the app) (now|today)/i);
    expect(allText(homeLd(SITE, false))).not.toContain("apps.apple.com");
  });

  it("keeps titles and descriptions in search-friendly lengths", () => {
    for (const v of variants) {
      if (!v) continue;
      expect(v.title.length).toBeLessThanOrEqual(60);
      expect(v.description.length).toBeGreaterThanOrEqual(70);
      expect(v.description.length).toBeLessThanOrEqual(170);
    }
  });
});

describe("home FAQ", () => {
  it("only lists questions about things that work today", async () => {
    const { HELP } = await import("../help");
    const { HOME_FAQ_IDS } = await import("./pages");
    for (const id of HOME_FAQ_IDS) {
      const entry = HELP.find((e) => e.id === id);
      expect(entry, id).toBeDefined();
      expect(entry?.status).toBeUndefined();
    }
  });
});

describe("decision pages", () => {
  const pages = DECISION_ROUTES.map((r) => landingPageFor(r, false));

  it("has a page for every decision route", () => {
    for (const r of DECISION_ROUTES) expect(landingPageFor(r, false)?.route).toBe(r);
  });

  it("dates every competitor price and links each vendor's own pricing page", () => {
    for (const p of pages) {
      const t = allText(p);
      expect(t).toContain(`as of ${COMPETITOR_PRICES_CHECKED.label}`);
      expect(p?.updated).toBe(COMPETITOR_PRICES_CHECKED.iso);
      const outside = (p?.sections ?? []).flatMap((s) => s.links ?? []).filter((l) => !l.href.startsWith("/"));
      for (const l of outside) expect(l.href).toMatch(/^https:\/\//);
      if (/Mindbody/.test(t)) expect(t).toContain("https://www.mindbodyonline.com/business/pricing");
    }
  });

  it("opens with a 40 to 80 word answer", () => {
    for (const p of pages) {
      const words = (p?.intro[0] ?? "").split(/\s+/).filter(Boolean).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
    }
  });

  it("keeps to the copy rules and makes no undecided promises", () => {
    for (const p of pages) {
      const t = allText(p);
      expect(t).not.toContain("\u2014");
      expect(t).not.toContain("!");
      expect(t).not.toMatch(/ai-powered/i);
      expect(t).not.toMatch(/\bfree\b/i);
      expect(t).not.toMatch(/no contract|cancel any ?time|price lock/i);
      expect(t).toContain(BETA_PRICE.line);
    }
  });

  it("emits no FAQ schema and says when the page was checked", () => {
    for (const p of pages) {
      if (!p) continue;
      expect(p.faq).toHaveLength(0);
      const ld = landingLd(SITE, p, false);
      expect(allText(ld)).not.toContain("FAQPage");
      expect(ld.find((o) => o["@type"] === "WebPage")).toMatchObject({ dateModified: COMPETITOR_PRICES_CHECKED.iso });
    }
  });

  it("keeps titles and descriptions in search-friendly lengths", () => {
    for (const p of pages) {
      expect(p?.title.length).toBeLessThanOrEqual(60);
      expect(p?.description.length).toBeGreaterThanOrEqual(120);
      expect(p?.description.length).toBeLessThanOrEqual(158);
    }
  });
});
