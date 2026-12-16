import { describe, expect, it } from "vitest";
import { appOf, belongsToOtherApp, invoiceBelongsToOtherApp } from "./stripeAppScope";

describe("stripe app scope", () => {
  it("treats unmarked objects as ours", () => {
    expect(belongsToOtherApp({ metadata: {} })).toBe(false);
    expect(belongsToOtherApp({ metadata: null })).toBe(false);
    expect(belongsToOtherApp(undefined)).toBe(false);
    expect(belongsToOtherApp({ metadata: { type: "membership" } })).toBe(false);
  });

  it("treats objects marked for this app as ours", () => {
    expect(belongsToOtherApp({ metadata: { app: "tandava" } })).toBe(false);
  });

  it("ignores objects marked for another app", () => {
    expect(belongsToOtherApp({ metadata: { app: "other-app" } })).toBe(true);
    expect(appOf({ metadata: { app: " other-app " } })).toBe("other-app");
    expect(belongsToOtherApp({ metadata: { app: "  " } })).toBe(false);
  });

  it("reads a renewal invoice's subscription metadata on old and new API shapes", () => {
    expect(invoiceBelongsToOtherApp({ subscription_details: { metadata: { app: "other-app" } } })).toBe(true);
    expect(invoiceBelongsToOtherApp({ parent: { subscription_details: { metadata: { app: "other-app" } } } })).toBe(true);
    expect(invoiceBelongsToOtherApp({ metadata: {}, subscription_details: { metadata: {} } })).toBe(false);
    expect(invoiceBelongsToOtherApp({ subscription_details: { metadata: { app: "tandava" } } })).toBe(false);
  });
});
