import { expect, test, type Page } from "@playwright/test";
import { STUDIO } from "./helpers";

async function dashboard(page: Page, role: string, staffRole = role) {
  const user = {
    id: "22222222-2222-2222-2222-222222222222", email: "studio@example.com",
    role: "authenticated", aud: "authenticated", app_metadata: {}, user_metadata: {},
  };
  await page.addInitScript(user => {
    // Returning session with identity linking and signup consent already handled.
    sessionStorage.setItem("tandava.linked." + user.id, "1");
    sessionStorage.setItem("tandava.consent." + user.id, "1");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      user, access_token: "e2e-token", refresh_token: "e2e-refresh", token_type: "bearer",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    }));
  }, user);

  const state = { fail: false, empty: false, reads: 0, mutations: [] as string[] };
  const occurrence = {
    id: "flow", starts_at: new Date(Date.now() + 3600000).toISOString(),
    ends_at: new Date(Date.now() + 7200000).toISOString(), is_cancelled: false,
    studio: { timezone: "America/Chicago" }, offering: { name: "Morning Flow" },
    capacity: 2, bookings: ["confirmed", "checked_in", "cancelled", "waitlisted"].map(status => ({ status })),
  };
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = url.pathname;
    const reads = ["/rest/v1/rpc/get_my_effective_role", "/rest/v1/rpc/get_my_admin_studio", "/rest/v1/rpc/get_studio_staff_names"];
    if (request.method() !== "GET" && !(request.method() === "POST" && reads.includes(path))) {
      state.mutations.push(path);
      return json({}, 403);
    }
    if (path === "/auth/v1/user") return json(user);
    if (path === "/rest/v1/profiles") return json({ ...user, first_name: "Test", last_name: "User" });
    if (path === "/rest/v1/rpc/get_my_effective_role") return json(role);
    if (path === "/rest/v1/rpc/get_my_admin_studio") {
      return json([{ ...STUDIO.studio, studio_id: STUDIO.studio.id, staff_role: staffRole }]);
    }
    if (path === "/rest/v1/class_occurrences") {
      state.reads++;
      if (state.fail) return json({ message: "Unavailable" }, 400);
      return json(state.empty ? [] : [
        occurrence,
        { ...occurrence, id: "missing", capacity: null, offering: { name: "Stretch" } },
        { ...occurrence, id: "silent", bookings: null, offering: { name: "Quiet" } },
      ]);
    }
    return json([]);
  });
  return state;
}

for (const [role, width] of [["owner", 390], ["admin", 1440]] as const) {
  test(`${role} can review reported demand at ${width}px without writing`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await dashboard(page, role);
    await page.goto("/manage");
    const review = page.getByRole("region", { name: "Capacity review" });
    const flow = review.getByRole("listitem").filter({ hasText: "Morning Flow" });
    await expect(flow).toContainText("Reported bookings 2");
    await expect(flow).toContainText("Capacity 2");
    await expect(flow).toContainText("Reported waitlist 1");
    await expect(review).toContainText("Capacity unknown");
    await expect(review).not.toContainText("Quiet");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`capacity-${width}.png`), fullPage: true });
    await review.getByRole("link", { name: "Review schedule" }).click();
    await expect(page).toHaveURL(/\/manage\/schedule$/);
    expect(state.mutations).toEqual([]);
  });
}

test("an unavailable report can be retried and empty data is qualified", async ({ page }) => {
  const state = await dashboard(page, "owner");
  state.fail = true;
  await page.goto("/manage");
  const review = page.getByRole("region", { name: "Capacity review" });
  await expect(review.getByRole("alert")).toBeVisible();
  state.fail = false;
  state.empty = true;
  await review.getByRole("button", { name: "Try again" }).click();
  await expect(review).toContainText("No matches in the available class data");
  expect(state.mutations).toEqual([]);
});

test("schedule permission alone cannot load counts for a teacher at the studio", async ({ page }) => {
  const state = await dashboard(page, "owner", "teacher");
  await page.goto("/manage");
  await expect(page.getByRole("link", { name: "Open schedule" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Capacity review" })).toHaveCount(0);
  expect(state.reads).toBe(0);
  expect(state.mutations).toEqual([]);
});
