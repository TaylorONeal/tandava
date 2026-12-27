import { beforeEach, expect, it, vi } from "vitest";
import { openCustomerPortal } from "./stripe";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), open: vi.fn() }));
vi.mock("@/lib/backend", () => ({ api: { invoke: mocks.invoke } }));
vi.mock("@/lib/native/checkout", () => ({ openBillingUrl: mocks.open }));
vi.mock("@/lib/analytics/session", () => ({}));
vi.mock("@stripe/stripe-js", () => ({}));

beforeEach(() => { vi.resetAllMocks(); });

it("handles a rejected transport without passing through its exception", async () => {
  mocks.invoke.mockRejectedValueOnce(new Error("PRIVATE_TRANSPORT_DETAIL"));
  const result = await openCustomerPortal("studio", "membership");
  expect(result.error).toBeTruthy();
  expect(result.error).not.toContain("PRIVATE_TRANSPORT_DETAIL");
  expect(mocks.open).not.toHaveBeenCalled();
});

it("never shows upstream error details from an older portal endpoint", async () => {
  mocks.invoke.mockResolvedValue({ error: { message: "PRIVATE_UPSTREAM_DETAIL" } });
  const result = await openCustomerPortal("studio", "membership");
  expect(result.error).toBeTruthy();
  expect(result.error).not.toContain("PRIVATE_UPSTREAM_DETAIL");
  expect(mocks.open).not.toHaveBeenCalled();
});

it("forwards the chosen pair and uses the guarded billing opener", async () => {
  const url = "https://billing.stripe.com/session/test";
  mocks.invoke.mockResolvedValue({ data: { url } });
  mocks.open.mockResolvedValue({});
  await openCustomerPortal("studio", "membership");
  expect(mocks.invoke).toHaveBeenCalledWith("stripe-portal", { studioId: "studio", membershipId: "membership" });
  expect(mocks.open).toHaveBeenCalledWith(url);
});
