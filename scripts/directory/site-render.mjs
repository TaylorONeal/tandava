/**
 * Rendered site check: for studios whose pages showed no vendor in plain HTML,
 * open the same pages in a headless browser and watch which hosts the page
 * loads from. Booking widgets (Mindbody, Walla, Momence and others) often load
 * only from script, so the request list is the evidence.
 *
 * Reads only pages the plain site check already read (robots.txt was checked
 * there), signs in to nothing, clicks nothing, fills nothing. Results are
 * written back to data/directory/site-checks.json under `rendered`, and the
 * build merges them like any other site check finding.
 *
 * Needs Playwright's Chromium (npx playwright install chromium). Runs in
 * GitHub Actions (directory-refresh.yml).
 *
 * Usage: node scripts/directory/site-render.mjs [--limit N] [--force]
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileSignatures, detectSoftware } from "./detect.mjs";
import { withHints } from "./detect-hints.mjs";
import { thirdPartyHosts } from "./crawl.mjs";
import { USER_AGENT } from "./site-check.mjs";

export const RENDER_VERSION = 1;
const MAX_PAGES = 3;
const WAIT_MS = 6_000;

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const p = (...a) => join(root, ...a);

const realVendor = (c) => (c.platforms ?? []).some((x) => x.role !== "website") || (c.rendered?.platforms ?? []).some((x) => x.role !== "website");

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;
  const { chromium } = await import("@playwright/test");
  const software = JSON.parse(await readFile(p("src", "data", "taxonomy", "studio-software.json"), "utf8"));
  const hints = JSON.parse(await readFile(p("src", "data", "directory", "detect-hints.json"), "utf8"));
  const sigs = compileSignatures(withHints(software, hints));
  const cachePath = p("data", "directory", "site-checks.json");
  const cache = JSON.parse(await readFile(cachePath, "utf8"));
  const today = new Date().toISOString().slice(0, 10);

  const queue = Object.entries(cache.sites)
    .filter(([, c]) => c.status === "ok" && !realVendor(c) && (force || (c.rendered?.version ?? 0) < RENDER_VERSION || c.rendered?.checked_on !== c.checked_on))
    .slice(0, limit);
  console.log(`Rendering ${queue.length} sites.`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ userAgent: USER_AGENT, javaScriptEnabled: true });
  let found = 0;
  for (const [domain, c] of queue) {
    const urls = [c.homepage, ...(c.pages ?? []).filter((u) => u !== c.homepage)].slice(0, MAX_PAGES);
    const seen = new Set();
    const items = [];
    for (const url of urls) {
      const page = await context.newPage();
      page.on("request", (req) => {
        const u = req.url();
        if (!/^https?:/.test(u)) return;
        const key = u.split("?")[0];
        if (seen.has(key)) return;
        seen.add(key);
        items.push({ url: key, via: req.resourceType() === "document" && req.frame() !== page.mainFrame() ? "iframe" : "script_fingerprint" });
      });
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
        await page.waitForTimeout(WAIT_MS);
        // Links and frames the scripts added after load.
        const added = await page.evaluate(() => [
          ...[...document.querySelectorAll("a[href]")].map((a) => a.href),
          ...[...document.querySelectorAll("iframe[src]")].map((f) => f.src),
        ]);
        for (const u of added) if (/^https?:/.test(u)) items.push({ url: u.split("?")[0], via: "booking_link_domain" });
      } catch {
        /* a page that never settles says nothing about its software */
      } finally {
        await page.close();
      }
    }
    const platforms = detectSoftware(items, sigs, { observedOn: today }).map((s) => ({
      platform_id: s.platform_id,
      role: s.role,
      detected_via: s.detected_via,
      evidence: s.evidence,
      confidence: s.confidence,
    }));
    if (platforms.some((x) => x.role !== "website")) found++;
    cache.sites[domain].rendered = {
      version: RENDER_VERSION,
      checked_on: c.checked_on,
      rendered_on: today,
      platforms,
      unmatched_hosts: thirdPartyHosts(items.map((x) => x.url), c.homepage).slice(0, 40),
    };
  }
  await browser.close();
  await writeFile(cachePath, JSON.stringify(cache, null, 2) + "\n");
  console.log(JSON.stringify({ rendered: queue.length, with_software: found }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
