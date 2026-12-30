import { expect, test, type Page } from "@playwright/test";

async function studioSession(page: Page, role: "owner" | "admin" = "owner") {
  const user = {
    id: "0a000000-0000-0000-0000-00000000000a", email: "owner@test.dev",
    aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
  };
  await page.addInitScript(user => {
    if (sessionStorage.getItem("e2e-owner-seeded")) return;
    sessionStorage.setItem("e2e-owner-seeded", "yes");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "e2e-token", refresh_token: "e2e-refresh", token_type: "bearer",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }));
  }, user);
  const state: { saveMode: "ok" | "missing" | "mismatch"; staffRequests: number; logoutAttempts: number; rejectLogout: boolean; timezone: string | null; savedTimezone: string | null; importMode: string; importStudio: string | null; studioMode: string } = {
    saveMode: "ok", staffRequests: 0, logoutAttempts: 0, rejectLogout: false, timezone: null, savedTimezone: null, importMode: "failed", importStudio: null, studioMode: "ready",
  };
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request();
    const url = request.url();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.includes("/auth/v1/logout")) {
      state.logoutAttempts++;
      return json(state.rejectLogout ? { message: "Please retry sign out" } : {}, state.rejectLogout ? 503 : 200);
    }
    if (url.includes("/auth/v1/user")) return json(user);
    if (url.includes("/rpc/get_my_effective_role")) return json(role);
    if (url.includes("/rest/v1/profiles")) return json({ ...user, first_name: "Olive", last_name: "Owner" });
    if (url.includes("/rpc/get_my_admin_studio") && state.studioMode === "failed") return json({ message: "Studio unavailable" }, 503);
    if (url.includes("/rpc/get_my_admin_studio") && state.studioMode === "empty") return json([]);
    if (url.includes("/rpc/get_my_admin_studio")) return json([{ studio_id: "11111111-1111-1111-1111-111111111111", name: "Test Studio", slug: "test-studio", currency: "usd", staff_role: role }]);
    if (url.includes("/functions/v1/import-members")) {
      state.importStudio = request.postDataJSON().studioId;
      if (state.importMode === "failed") return json({ error: "Synthetic service failure" }, 503);
      if (state.importMode === "missing") return json(null);
      if (state.importMode === "inconsistent") return json({ total: 1, success: 2, skipped: 0, errors: [] });
      return json({ total: 1, success: 1, skipped: 0, errors: [] });
    }
    if (url.includes("/functions/v1/onboarding")) {
      const body = request.postDataJSON();
      if (body.step === "staff_list") {
        if (body.studioId !== "11111111-1111-1111-1111-111111111111") return json({}, 409);
        state.staffRequests++;
        return json({ staff: [] });
      }
      if (body.step === "studio") {
        state.savedTimezone = body.data.timezone;
        if (state.saveMode === "missing") return json(null);
        return json({ ok: true, studioId: state.saveMode === "mismatch" ? "another-studio" : "11111111-1111-1111-1111-111111111111" });
      }
      return json({ studioId: body.studioId ?? null, studio: state.timezone ? { timezone: state.timezone } : undefined, completedSteps: [], currentStep: "studio" });
    }
    return json([]);
  });
  return state;
}

test("admin deep links to owner-only Team return to the dashboard without requesting staff", async ({ page }) => {
  const state = await studioSession(page, "admin");
  await page.goto("/manage/teachers");
  await expect(page).toHaveURL(/\/manage$/);
  expect(state.staffRequests).toBe(0);
});

test("owners can open Team directly", async ({ page }) => {
  const state = await studioSession(page);
  await page.goto("/manage/teachers");
  await expect(page.getByRole("heading", { name: "Team", exact: true })).toBeVisible();
  await expect.poll(() => state.staffRequests).toBeGreaterThan(0);
});

test("phone setup has named steps and keeps the selected step within the screen", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await studioSession(page);
  await page.goto("/manage/onboarding");
  await expect(page.getByText("0 of 11 completed", { exact: true })).toBeVisible();
  const steps = page.getByRole("navigation", { name: "Studio setup steps" });
  await expect(steps.getByRole("button", { name: "Studio Info", exact: true })).toBeVisible();
  await expect(steps.getByRole("button", { name: "Studio Info", exact: true })).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("link", { name: "Student View", exact: true })).toHaveAttribute("href", "/discover");
  await page.screenshot({ path: testInfo.outputPath("onboarding-phone-after.png"), fullPage: true });
  await steps.getByRole("button", { name: "Location", exact: true }).click();
  await expect(page.getByLabel("Street Address")).toBeVisible();
  await expect(steps.getByRole("button", { name: "Location", exact: true })).toHaveAttribute("aria-current", "step");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await steps.getByRole("button", { name: "Studio Info", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: testInfo.outputPath("onboarding-desktop-after.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

for (const mode of ["missing", "mismatch"] as const) {
  test(`setup keeps the draft when save confirmation is ${mode}`, async ({ page }) => {
    const state = await studioSession(page);
    state.timezone = "Europe/London";
    state.saveMode = mode;
    await page.goto("/manage/onboarding");
    await expect(page.getByLabel("Timezone", { exact: true })).toHaveText("Europe / London");
    await page.getByLabel("Studio Name").fill("Test Studio");
    await page.getByRole("button", { name: "Save & Continue" }).click();
    await expect(page.getByText("Couldn't save", { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel("Studio Name")).toHaveValue("Test Studio");
    await expect(page.getByLabel("Street Address")).toHaveCount(0);
  });
}

test("studio setup searches global time zones, saves the choice and restores the stored zone", async ({ page }) => {
  const state = await studioSession(page);
  await page.goto("/manage/onboarding");
  const localZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveText(localZone.replace(/_/g, " ").replace(/\//g, " / "));
  await page.getByLabel("Timezone", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search time zones" }).fill("Bali");
  await page.getByRole("option", { name: "Asia / Makassar" }).click();
  await page.getByLabel("Studio Name").fill("Synthetic Studio");
  await page.getByRole("button", { name: "Save & Continue" }).click();
  await expect(page.getByLabel("Street Address")).toBeVisible();
  expect(state.savedTimezone).toBe("Asia/Makassar");
  state.timezone = "Europe/London";
  await page.reload();
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveText("Europe / London");
  await page.getByRole("button", { name: "Branding", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Branding", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload Logo" })).toHaveCount(0);
});

test("phone navigation scrolls to Settings and closes after choosing a route", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await studioSession(page);
  await page.goto("/manage/onboarding");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const navigation = page.getByRole("navigation", { name: "Studio navigation" });
  const settings = navigation.getByRole("link", { name: "Settings", exact: true });
  await settings.scrollIntoViewIfNeeded();
  await expect(settings).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("studio-navigation-phone-after.png") });
  await settings.click();
  await expect(page).toHaveURL(/\/manage\/settings$/);
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();
});

test("studio sign out ends the session and a failed request remains retryable", async ({ page }) => {
  const state = await studioSession(page);
  state.rejectLogout = true;
  await page.goto("/manage/onboarding");
  await page.getByRole("button", { name: "Open user menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page.getByText("Couldn't sign out").first()).toBeVisible();
  expect(state.logoutAttempts).toBe(1);
  await expect(page).toHaveURL(/\/manage\/onboarding$/);
  state.rejectLogout = false;
  await page.getByRole("button", { name: "Open user menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  expect(state.logoutAttempts).toBe(2);
  expect(await page.evaluate(() => localStorage.getItem("sb-127-auth-token"))).toBeNull();
  await page.goto("/manage/onboarding");
  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('live studio dashboard and navigation never present sample business records', async ({ page }, testInfo) => {
  await studioSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/manage');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.evaluate(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))); });
  await page.screenshot({ path: testInfo.outputPath('studio-dashboard-phone.png'), fullPage: true });
  await expect(page.getByText('12 class packs expiring this week')).toHaveCount(0);
  await expect(page.getByText('Mia Tanaka', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open schedule', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  const nav = page.getByRole('navigation', { name: 'Studio navigation' });
  for (const name of ['Products', 'Inventory', 'Students', 'Financials', 'Campaigns', 'Reports']) {
    await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
  await page.evaluate(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))); });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: testInfo.outputPath('studio-dashboard-desktop.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

for (const path of ['/manage/products', '/manage/campaigns', '/manage/members/someone', '/manage/financials']) {
  test(`live deep link ${path} cannot render or mutate sample business data`, async ({ page }) => {
    await studioSession(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'This tool is not available yet' })).toBeVisible();
    await expect(page.getByText('Mia Tanaka', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /save|pause membership|new campaign|add product/i })).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/manage$/);
  });
}


test('CSV import requires server confirmation and can retry without claiming success', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await studioSession(page);
  await page.goto('/manage/import');
  await page.getByRole('button', { name: /Generic CSV Import/ }).click();
  await page.getByRole('button', { name: /Clients \/ Students/ }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'synthetic-members.csv', mimeType: 'text/csv', buffer: Buffer.from('First Name,Last Name,Email\nTest,Member,synthetic@example.test\n') });
  await expect(page.getByRole('button', { name: /Preview/ })).toBeVisible();
  await expect(page.getByText('Format detected', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('import-mapping-phone.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: /Preview/ }).click();
  await expect(page.getByText('Import into Test Studio', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('import-preview-phone.png'), fullPage: true });
  await page.getByRole('button', { name: 'Start Import', exact: true }).click();
  await expect(page.getByText('Import failed', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Import', exact: true })).toBeVisible();
  await expect(page.getByText('Your data has been successfully imported')).toHaveCount(0);
  state.importMode = 'missing';
  await page.getByRole('button', { name: 'Start Import', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start Import', exact: true })).toBeVisible();
  state.importMode = 'inconsistent';
  await page.getByRole('button', { name: 'Start Import', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start Import', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Import results' })).toHaveCount(0);
  state.importMode = 'success';
  await page.getByRole('button', { name: 'Start Import', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Import results', exact: true })).toBeVisible();
  expect(state.importStudio).toBe('11111111-1111-1111-1111-111111111111');
  await expect(page.getByText('1 member imported.')).toBeVisible();
});


test('studio dashboard shows setup for no studio and recovers a load failure', async ({ page }) => {
  const state = await studioSession(page);
  state.studioMode = 'empty';
  await page.goto('/manage');
  await expect(page.getByRole('link', { name: 'Set up your studio', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open schedule', exact: true })).toHaveCount(0);
  state.studioMode = 'failed';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('link', { name: 'Open schedule', exact: true })).toHaveCount(0);
  state.studioMode = 'ready';
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open schedule', exact: true })).toBeVisible();
});

test("setup stays on the same step when skipping is not confirmed", async ({ page }) => {
  const state = await studioSession(page);
  state.timezone = "Europe/London";
  await page.goto("/manage/onboarding");
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveText("Europe / London");
  await page.getByRole("button", { name: "Location", exact: true }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByText("Couldn't skip").first()).toBeVisible();
  await expect(page.getByLabel("Street Address")).toBeVisible();
});

test("failed setup restore cannot start a second studio and is retryable", async ({ page }) => {
  const state = await studioSession(page);
  state.studioMode = "failed";
  await page.goto("/manage/onboarding");
  await expect(page.getByText(/couldn’t load your studio setup/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save & Continue" })).toHaveCount(0);
  state.studioMode = "ready";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Studio Name")).toBeVisible();
});

test("setup does not restore a different account's or unowned draft", async ({ page }) => {
  const state = await studioSession(page);
  state.studioMode = "empty";
  await page.addInitScript(() => {
    const other = JSON.stringify({ f: { studioName: "Other account" } });
    localStorage.setItem("tandava:onboarding-draft", other);
    localStorage.setItem("tandava:onboarding-draft:other", other);
  });
  await page.goto("/manage/onboarding");
  const input = page.getByLabel("Studio Name");
  await expect(input).toHaveValue("");
  await input.fill("My studio");
  await expect.poll(() => page.evaluate(() =>
    localStorage.getItem("tandava:onboarding-draft:0a000000-0000-0000-0000-00000000000a")
  )).toContain("My studio");
  await page.reload();
  await expect(input).toHaveValue("My studio");
});

test("returning from Stripe cannot claim readiness while charges are disabled", async ({ page }) => {
  const state = await studioSession(page);
  state.timezone = "Europe/London";
  await page.route("**/functions/v1/stripe-connect", async route => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    expect(route.request().postDataJSON()).toEqual({ action: "status", studioId: "11111111-1111-1111-1111-111111111111" });
    return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { connected: true, chargesEnabled: false } });
  });
  await page.goto("/manage/onboarding?stripe=return");
  await expect(page.getByText("Stripe is reviewing your details").first()).toBeVisible();
  await expect(page.getByText("Payments are set up")).toHaveCount(0);
});

test("an earlier admin assignment cannot redirect owner setup or Team", async ({ page }) => {
  await studioSession(page);
  const adminId = "22222222-2222-2222-2222-222222222222";
  const ownerId = "11111111-1111-1111-1111-111111111111";
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  const targets: string[] = [];
  await page.route("http://127.0.0.1:54321/**", async route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    if (request.url().includes("/rpc/get_my_admin_studio")) {
      return route.fulfill({ headers, json: [{ studio_id: adminId, name: "Admin studio", staff_role: "admin" }] });
    }
    if (request.url().includes("/functions/v1/onboarding")) {
      const body = request.postDataJSON();
      if (body.studioId === adminId) return route.fulfill({ headers, status: 409, json: {} });
      if (body.step === "status") return route.fulfill({ headers, json: {
        ok: true, studioId: ownerId, studio: { name: "Owned studio" }, completedSteps: [], currentStep: "studio",
      } });
      if (body.step === "staff_list") targets.push(body.studioId);
    }
    return route.fallback();
  });
  await page.goto("/manage/onboarding");
  await expect(page.getByLabel("Studio Name")).toHaveValue("Owned studio");
  await page.goto("/manage/teachers");
  await expect.poll(() => targets).toContain(ownerId);
  expect(targets.every(id => id === ownerId)).toBe(true);
});

test("payments are set up for the studio a teacher owns, not the one they joined first", async ({ page }) => {
  await studioSession(page);
  const joined = "22222222-2222-2222-2222-222222222222";
  const owned = "11111111-1111-1111-1111-111111111111";
  const asked: string[] = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  await page.route("**/rest/v1/rpc/get_my_studio", route => route.request().method() === "OPTIONS"
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ headers: cors, json: [{ studio_id: joined, name: "First Studio", slug: "first-studio", staff_role: "teacher" }] }));
  await page.route("**/functions/v1/stripe-connect", route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON().studioId);
    return route.fulfill({ headers: cors, json: { ok: true, connected: true, chargesEnabled: true } });
  });
  const settingsFor: string[] = [];
  await page.route("**/rest/v1/studios?*", route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    settingsFor.push(new URL(route.request().url()).searchParams.get("id") ?? "");
    return route.fulfill({ headers: cors, json: { id: owned, name: "My Studio", slug: "my-studio", timezone: "America/Chicago", currency: "USD" } });
  });
  await page.goto("/manage/settings");
  await page.getByRole("tab", { name: /Payments|Billing/ }).click();
  await expect(page.getByText("Card payments on")).toBeVisible();
  expect([...new Set(asked)]).toEqual([owned]);
  expect([...new Set(settingsFor)]).toEqual([`eq.${owned}`]);
});
