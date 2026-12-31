/**
 * Site checker: finds which studio software a studio uses from its own site.
 *
 * For each studio website in data/directory/studios.json it:
 *   1. reads robots.txt and skips the site if our user agent (or *) may not fetch "/",
 *   2. fetches the homepage (no sign-in, no forms, no query strings added),
 *   3. follows up to 8 of the site's own Schedule, Book, Pricing, Membership,
 *      Sign in or Gift card pages that robots.txt allows (crawl.mjs),
 *   4. gives a branded booking subdomain or a short link one request,
 *   5. looks for links, iframes and scripts that point at a known vendor
 *      (src/data/taxonomy/studio-software.json signatures plus
 *      src/data/directory/detect-hints.json), and keeps the public facts the
 *      studio publishes: Instagram, Facebook, phone, street, styles.
 *
 * Results go to data/directory/site-checks.json, keyed by website domain. The
 * build (build-studios.mjs) merges them into each record's software history.
 *
 * Polite by design: at most 13 pages per studio, a few sites at a time, a pause
 * between requests, a 10 second timeout, results cached for 25 days.
 * Runs in GitHub Actions (directory-refresh.yml), never on a person's machine.
 *
 * Usage: node scripts/directory/site-check.mjs [--force] [--limit N] [--market id]
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileSignatures, detectSoftware, matchUrl } from "./detect.mjs";
import { extractFacts, isHop, offlineBookingSignal, parkedSignal, outboundBookingLinks, pageText, pagesToFollow, thirdPartyHosts } from "./crawl.mjs";
import { inferStyles } from "./normalize.mjs";
import { withHints } from "./detect-hints.mjs";

export const USER_AGENT = "TandavaStudioDirectory/1.0 (+https://tandavastudio.com/studios/about)";
const ROBOTS_TOKEN = "tandavastudiodirectory";
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_500_000;
const CONCURRENCY = 4;
const PAUSE_MS = 1_000;
const FRESH_DAYS = 25;
const MAX_PAGES = 8;
const MAX_HOPS = 4;
/** Bump when the check reads more, so every site is read again once. */
export const CHECK_VERSION = 3;

/** "+1-773-555-0100" -> "+17735550100". */
export const compactPhone = (raw) => (raw ? String(raw).split(";")[0].replace(/[^\d+]/g, "") || null : null);

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const p = (...a) => join(root, ...a);

/**
 * Minimal robots.txt reader: is `path` allowed for our agent?
 * Uses the most specific group (our token beats *), longest matching rule wins,
 * Allow wins a tie. Good enough for "/" and simple prefixes.
 */
export function robotsAllows(robotsTxt, path = "/") {
  if (!robotsTxt) return true;
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!current) continue;
      if (key === "allow" || key === "disallow") current.rules.push({ allow: key === "allow", path: value });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && ROBOTS_TOKEN.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  let best = null;
  for (const g of chosen) {
    for (const r of g.rules) {
      if (r.path === "") continue; // "Disallow:" with no path allows everything
      // Google-style patterns: * is any run of characters, a trailing $ anchors the end.
      const anchored = r.path.endsWith("$");
      const body = anchored ? r.path.slice(0, -1) : r.path;
      const re = new RegExp("^" + body.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
      if (!re.test(path)) continue;
      const len = r.path.length;
      if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow };
    }
  }
  return best ? best.allow : true;
}

/** Links with how they were found: iframe, script or a plain link. */
export function vendorCandidates(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const push = (raw, via) => {
    let u;
    try {
      u = new URL(raw.trim(), baseUrl);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol)) return;
    const key = `${u.origin}${u.pathname}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: key, via });
  };
  const tagRe = /<(iframe|script|a|link|form|img)\b[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(html))) {
    const tag = m[1].toLowerCase();
    const attrRe = /\b(href|src|action|data-src|data-url|data-widget-url)\s*=\s*["']([^"'#]+)["']/gi;
    let a;
    while ((a = attrRe.exec(m[0]))) {
      const via = tag === "iframe" ? "iframe" : tag === "script" ? "script_fingerprint" : "booking_link_domain";
      push(a[2], via);
    }
  }
  // Widgets often load from inline script config, so catch bare vendor URLs too.
  const bare = /https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s"'<>)\\]*)?/gi;
  while ((m = bare.exec(html))) push(m[0], "script_fingerprint");
  return out;
}

async function fetchText(url, { accept = "text/html" } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "user-agent": USER_AGENT, accept },
    });
    const reader = res.body?.getReader();
    let size = 0;
    const chunks = [];
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        chunks.push(value);
        if (size > MAX_BYTES) {
          ctrl.abort();
          break;
        }
      }
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
    return { status: res.status, finalUrl: res.url || url, text };
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Check one site. Never throws; failures are recorded.
 *
 * Reads the homepage, then up to MAX_PAGES same-site pages that look like the
 * way people book (Schedule, Book, Pricing, Membership, Sign in, Gift cards),
 * each only if robots.txt allows it. Outbound booking links on a branded
 * subdomain, and short links or link-in-bio pages, get one request each to see
 * where they lead. Vendors are matched on every link, iframe and script found.
 */
export async function checkSite(website, sigs, { today, fetcher = fetchText, styles = [], pause = PAUSE_MS } = {}) {
  const base = new URL(website);
  const result = {
    checked_on: today,
    homepage: base.origin + "/",
    status: "ok",
    http_status: null,
    pages: [],
    platforms: [],
    unmatched_hosts: [],
    facts: null,
    offline_booking: null,
    styles: [],
  };
  try {
    const robots = await fetcher(`${base.origin}/robots.txt`, { accept: "text/plain" }).catch(() => null);
    const robotsText = robots && robots.status === 200 && !/<html/i.test(robots.text.slice(0, 300)) ? robots.text : "";
    if (!robotsAllows(robotsText, "/")) {
      result.status = "robots_disallowed";
      return result;
    }
    await sleep(pause);
    const page = await fetcher(base.origin + "/");
    result.http_status = page.status;
    if (page.status >= 400) {
      result.status = "http_error";
      return result;
    }
    const parked = parkedSignal(page.text);
    if (parked) {
      result.status = "parked";
      result.parked = parked;
      return result;
    }
    const pages = [{ url: page.finalUrl, html: page.text }];
    const finalBase = new URL(page.finalUrl);
    // A homepage that redirects to another site (a vendor page, say) is itself the evidence.
    const sameSite = (u) => u.hostname.replace(/^www\./, "") === finalBase.hostname.replace(/^www\./, "");
    for (const url of pagesToFollow(page.text, page.finalUrl, { max: MAX_PAGES })) {
      const u = new URL(url);
      if (!sameSite(u) || !robotsAllows(robotsText, u.pathname)) continue;
      await sleep(pause);
      const sub = await fetcher(url).catch(() => null);
      if (sub && sub.status < 400) pages.push({ url: sub.finalUrl, html: sub.text });
    }
    // One hop for branded booking subdomains and short or link-in-bio links.
    const studioDomain = finalBase.hostname.replace(/^www\./, "").split(".").slice(-2).join(".");
    const hops = new Set();
    for (const pg of pages) {
      for (const url of outboundBookingLinks(pg.html, pg.url)) {
        const h = new URL(url).hostname;
        const branded = h.endsWith(`.${studioDomain}`);
        if ((branded || isHop(url)) && !matchUrl(url, sigs)) hops.add(url);
      }
    }
    for (const url of [...hops].slice(0, MAX_HOPS)) {
      await sleep(pause);
      const hop = await fetcher(url).catch(() => null);
      if (hop && hop.status < 400) pages.push({ url: hop.finalUrl, html: hop.text, hop: true });
    }

    const items = [];
    const allUrls = [];
    for (const pg of pages) {
      items.push({ url: pg.url, via: "branded_subdomain" });
      for (const c of vendorCandidates(pg.html, pg.url)) {
        items.push(c);
        allUrls.push(c.url);
      }
    }
    result.pages = pages.map((pg) => pg.url);
    result.platforms = detectSoftware(items, sigs, { observedOn: today, sourceIndex: null }).map((s) => ({
      platform_id: s.platform_id,
      role: s.role,
      detected_via: s.detected_via,
      evidence: s.evidence,
      confidence: s.confidence,
    }));
    const matched = new Set(result.platforms.map((x) => new URL(x.evidence).hostname.replace(/^www\./, "")));
    result.unmatched_hosts = thirdPartyHosts(allUrls, page.finalUrl).filter((h) => !matched.has(h)).slice(0, 40);

    // Public facts the studio publishes about itself.
    const own = pages.filter((pg) => !pg.hop);
    const facts = { instagram: null, facebook: null, phone: null, street: null, postal_code: null };
    for (const pg of own) {
      const f = extractFacts(pg.html, pg.url);
      facts.instagram ??= f.instagram[0] ?? null;
      facts.facebook ??= f.facebook[0] ?? null;
      // Digits only: the build normalizes with the studio's country.
      facts.phone ??= compactPhone(f.json_phone ?? f.phones[0] ?? null);
      facts.street ??= f.street;
      facts.postal_code ??= f.postal_code;
      result.offline_booking ??= offlineBookingSignal(pg.html);
    }
    result.facts = facts;
    if (styles.length) result.styles = inferStyles(own.map((pg) => pageText(pg.html)).join(" "), styles);
  } catch (e) {
    result.status = e?.name === "AbortError" ? "timeout" : "fetch_error";
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;
  const onlyMarket = args.includes("--market") ? args[args.indexOf("--market") + 1] : null;
  const today = new Date().toISOString().slice(0, 10);

  const software = JSON.parse(await readFile(p("src", "data", "taxonomy", "studio-software.json"), "utf8"));
  const sigs = compileSignatures(withHints(software, JSON.parse(await readFile(p("src", "data", "directory", "detect-hints.json"), "utf8"))));
  const styles = JSON.parse(await readFile(p("src", "data", "taxonomy", "styles.json"), "utf8")).styles;
  const { studios } = JSON.parse(await readFile(p("data", "directory", "studios.json"), "utf8"));
  const cachePath = p("data", "directory", "site-checks.json");
  const cache = existsSync(cachePath)
    ? JSON.parse(await readFile(cachePath, "utf8"))
    : { note: "Site checker results by website domain. Written by scripts/directory/site-check.mjs.", user_agent: USER_AGENT, sites: {} };

  const fresh = (d) => d && (Date.parse(today) - Date.parse(d)) / 86_400_000 < FRESH_DAYS;
  const queue = [];
  const seen = new Set();
  for (const r of studios) {
    if (!r.links?.website || !r.links?.website_domain) continue;
    if (r.listing === "hidden") continue;
    if (!["open", "temporarily_closed"].includes(r.status)) continue;
    if (onlyMarket && r.market !== onlyMarket) continue;
    const d = r.links.website_domain;
    if (seen.has(d)) continue;
    seen.add(d);
    const c = cache.sites[d];
    // A good result stays fresh for 25 days; anything else is tried again next run.
    if (!force && c?.status === "ok" && (c.version ?? 1) >= CHECK_VERSION && fresh(c.last_attempt_on ?? c.checked_on)) continue;
    queue.push({ domain: d, website: r.links.website });
  }
  const work = queue.slice(0, limit);
  console.log(`Checking ${work.length} sites (${seen.size - queue.length} still fresh).`);

  let i = 0;
  const counts = {};
  async function worker() {
    while (i < work.length) {
      const job = work[i++];
      const res = { ...(await checkSite(job.website, sigs, { today, styles })), version: CHECK_VERSION };
      const prior = cache.sites[job.domain];
      // A timeout or error says nothing about the software, so keep the last good result.
      // A parked or for-sale domain is a finding, not an error, so it replaces it.
      if (res.status !== "ok" && res.status !== "parked" && prior?.status === "ok") {
        cache.sites[job.domain] = { ...prior, last_attempt_on: today, last_attempt_status: res.status };
      } else {
        cache.sites[job.domain] = res;
      }
      counts[res.status] = (counts[res.status] ?? 0) + 1;
      if (res.platforms.length) console.log(`${job.domain}: ${res.platforms.map((x) => x.platform_id).join(", ")}`);
      await sleep(PAUSE_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  cache.user_agent = USER_AGENT;
  cache.sites = Object.fromEntries(Object.entries(cache.sites).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(cachePath, JSON.stringify(cache, null, 2) + "\n");
  const withSoftware = Object.values(cache.sites).filter((s) => s.platforms.some((x) => x.role !== "website")).length;
  console.log(JSON.stringify({ checked: work.length, ...counts, sites_with_software: withSoftware }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
