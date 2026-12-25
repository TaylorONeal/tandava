import { describe, expect, it } from "vitest";
import { clientIp } from "./clientIp";

const h = (init: Record<string, string>) => new Headers(init);

describe("clientIp", () => {
  it("prefers the edge headers", () => {
    expect(clientIp(h({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }))).toBe("203.0.113.7");
  });

  it("uses the last forwarded hop, not a value the client prepended", () => {
    expect(clientIp(h({ "x-forwarded-for": "9.9.9.9, 8.8.8.8, 203.0.113.5" }))).toBe("203.0.113.5");
  });

  it("returns an empty string when nothing is known", () => {
    expect(clientIp(h({}))).toBe("");
  });
});
