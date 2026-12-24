import { describe, expect, it } from "vitest";
import { classifyLink } from "../lib/analytics/web";
import { SHOW_SISTER_APPS, SISTER_APPS } from "./sisterApps";

describe("sister apps", () => {
  it("link to each app's own site, tagged as Tandava referrals", () => {
    expect(SISTER_APPS.map((app) => new URL(app.href).hostname)).toEqual(["www.cuecraftyoga.com", "teachertree.app"]);
    for (const app of SISTER_APPS) {
      const params = new URL(app.href).searchParams;
      expect(params.get("utm_source")).toBe("tandava_site");
      expect(params.get("utm_campaign")).toBe("tandava_more_from_purafield");
    }
  });

  it("are counted as outbound clicks", () => {
    for (const app of SISTER_APPS) {
      expect(classifyLink(app.href, "tandavastudio.com")?.event).toBe("outbound_click");
    }
  });

  it("stay off for a self-hosted copy", () => {
    expect(SHOW_SISTER_APPS).toBe(false);
  });
});
