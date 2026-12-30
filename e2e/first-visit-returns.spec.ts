import { test, expect, type Page } from "@playwright/test";
import { STUDIO } from "./helpers";

const cohort = {
  cohort_start: "2026-02-15", cohort_end: "2026-03-16", first_visits: 8, returned: 3, pending: 5,
};

async function mockStudio(page: Page, role: string, staffRole = role) {
  const user = {
    id: "22222222-2222-2222-2222-222222222222", email: "studio@example.com",
    role: "authenticated", aud: "authenticated", app_metadata: {}, user_metadata: {},
  };
  await page.addInitScript(user => {
    sessionStorage.setItem("tandava.linked." + user.id, "1");
    sessionStorage.setItem("tandava.consent." + user.id, "1");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      user, access_token: "e2e-token", refresh_token: "e2e-refresh", token_type: "bearer",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    }));
  }, user);

  const state = { result: [cohort] as unknown, fail: false, requests: [] as unknown[], unexpected: [] as string[] };
  await page.route("http://127.0.0.1:54321/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (req.method() === "GET") {
      if (path === "/auth/v1/user") return json(user);
      if (path === "/rest/v1/profiles") return json({ ...user, first_name: "Test", last_name: "User" });
      if (path === "/rest/v1/automation_settings") return json([]);
    }
    if (req.method() === "POST") {
      if (path === "/rest/v1/rpc/get_my_effective_role") return json(role);
      if (path === "/rest/v1/rpc/get_my_admin_studio") {
        return json([{ ...STUDIO.studio, studio_id: STUDIO.studio.id, staff_role: staffRole }]);
      }
      if (path === "/rest/v1/rpc/get_first_visit_returns") {
        state.requests.push(req.postDataJSON());
        return state.fail ? json({ message: "Unavailable" }, 403) : json(state.result);
      }
    }
    state.unexpected.push(path);
    return json({}, 403);
  });
  return state;
}

test.use({ timezoneId: "America/Los_Angeles" });

for (const [role, width] of [["owner", 390], ["admin", 1440]] as const) {
  test(`${role} reviews attendance at ${width}px without writing`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await mockStudio(page, role);
    await page.goto("/manage");
    await page.getByRole("link", { name: /Member follow-up/ }).click();
    await expect(page).toHaveURL(/\/manage\/automations$/);
    const card = page.getByRole("region", { name: "Returns after a first recorded check-in" });
    await expect(card).toContainText("3 of 8");
    await expect(card).toContainText("Feb 15, 2026 – Mar 16, 2026");
    await expect(card).toContainText("5 still within the 14-day window");
    await expect(card).toContainText("can belong to a returning member");
    expect(state.requests).toEqual([{ p_studio_id: STUDIO.studio.id }]);
    expect(state.unexpected).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: info.outputPath(`returns-${width}.png`), fullPage: true });
  });
}

test("missing attendance, no mature visits and zero recorded returns stay distinct", async ({ page }) => {
  const state = await mockStudio(page, "owner");
  const card = page.getByRole("region", { name: "Returns after a first recorded check-in" });
  for (const [first_visits, returned, text] of [
    [null, null, "Incomplete check-in records"], [0, null, "No first check-ins"], [8, 0, "0 of 8"],
  ] as const) {
    state.result = [{ ...cohort, first_visits, returned }];
    await page.goto("/manage/automations");
    await expect(card).toContainText(text);
  }
  expect(state.unexpected).toEqual([]);
});

test("retry reads only the aggregate", async ({ page }) => {
  const state = await mockStudio(page, "owner");
  state.fail = true;
  await page.goto("/manage/automations");
  const card = page.getByRole("region", { name: "Returns after a first recorded check-in" });
  await expect(card.getByRole("alert")).toBeVisible();
  state.fail = false;
  await card.getByRole("button", { name: "Try again" }).click();
  await expect(card).toContainText("3 of 8");
  expect(state.requests).toHaveLength(2);
  expect(state.unexpected).toEqual([]);
});

test("a profile with no admin role at this studio cannot query attendance", async ({ page }) => {
  const state = await mockStudio(page, "owner", "teacher");
  const loaded = page.waitForResponse(response => response.url().includes("/rest/v1/automation_settings"));
  await page.goto("/manage/automations");
  await loaded;
  await expect(page.getByRole("heading", { name: /First-visit welcome/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Returns after a first recorded check-in" })).toHaveCount(0);
  expect(state.requests).toEqual([]);
  expect(state.unexpected).toEqual([]);
});
