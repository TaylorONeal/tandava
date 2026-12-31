/**
 * Past studio software, from dated public captures of the studio's own pages.
 *
 * For each studio site the site check could read (robots.txt allowed us and
 * the site did not refuse), it asks the Internet Archive's public index for
 * captures of the homepage and of the first booking page the check found (the
 * oldest, every other year, and the newest), reads those captures as they were,
 * and matches the same vendor signatures as the site check. A site that refused us is never read through
 * an archive.
 *
 * Results go to data/directory/site-history.json, keyed by website domain:
 * each vendor with its first and last capture dates, the capture it was last
 * seen in, and `replaced` when a later capture or today's check shows another
 * vendor in its place. The build (build-studios.mjs applyHistory) turns a
 * replaced vendor into a previous-software entry and gives a current one its
 * earliest date. History does not change, so a site is read once per
 * HISTORY_VERSION.
 *
 * Usage: node scripts/directory/site-history.mjs [--limit N] [--force]
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileSignatures, detectSoftware } from "./detect.mjs";
import { withHints } from "./detect-hints.mjs";
import { USER_AGENT, vendorCandidates } from "./site-check.mjs";

export const HISTORY_VERSION = 3;
const FIRST_YEAR = 2016;
// The archive cuts off clients that ask too fast (requests start failing at the
// network level), so one request at a time with a few seconds between them.
const CONCURRENCY = 1;
const PAUSE_MS = 4_000;
// The archive's index can take a minute to answer; a short timeout read as "no captures".
const TIMEOUT_MS = 90_000;
// Stop starting new sites after this many minutes; the next run carries on.
const BUDGET_MIN = Number(process.env.HISTORY_MINUTES ?? 100);
const MAX_BYTES = 1_500_000;

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const p = (...a) => join(root, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastError = "";

async function get(url, tries = 3) {
  for (let attempt = 0; attempt < tries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal, redirect: "follow", headers: { "user-agent": USER_AGENT } });
      if (res.status === 429 || res.status === 503) {
        await sleep(30_000 * (attempt + 1));
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer()).subarray(0, MAX_BYTES);
      return { status: res.status, text: buf.toString("utf8") };
    } catch (e) {
      lastError = e.name === "AbortError" ? "timeout" : e.message;
      await sleep(5_000);
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 0, text: "", error: lastError };
}

/** One capture a year (status 200, HTML) for one URL, oldest first. */
export function parseCdx(json) {
  let rows;
  try {
    rows = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const [head, ...body] = rows;
  const ti = head.indexOf("timestamp");
  const oi = head.indexOf("original");
  const byYear = new Map();
  for (const r of body) {
    const ts = r[ti];
    if (!/^\d{14}$/.test(ts ?? "")) continue;
    const y = ts.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, { timestamp: ts, original: r[oi] });
  }
  return [...byYear.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/** The oldest, the middle and the newest of one-a-year captures: enough to date a switch in few requests. */
export function thinCaptures(caps, max = 3) {
  if (caps.length <= max) return caps;
  const pick = new Set([0, caps.length - 1]);
  for (let k = 1; pick.size < max; k++) pick.add(Math.round((k * (caps.length - 1)) / (max - 1)));
  return [...pick].sort((a, b) => a - b).map((i) => caps[i]);
}

const dateOf = (ts) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;

/**
 * Fold per-capture findings into one entry per vendor. `today` is the list of
 * real vendor ids the current site check found.
 */
export function summarize(captures, todayIds) {
  const real = (x) => x.role !== "website";
  const byId = new Map();
  for (const c of captures) {
    for (const s of c.platforms) {
      const e = byId.get(s.platform_id) ?? { platform_id: s.platform_id, role: s.role, detected_via: s.detected_via, evidence: s.evidence, first_seen: c.date, last_seen: c.date, capture: c.capture };
      if (c.date < e.first_seen) e.first_seen = c.date;
      if (c.date >= e.last_seen) {
        e.last_seen = c.date;
        e.capture = c.capture;
        e.evidence = s.evidence;
      }
      byId.set(s.platform_id, e);
    }
  }
  const todaySet = new Set(todayIds);
  for (const e of byId.values()) {
    if (!real(e) || todaySet.has(e.platform_id)) {
      e.replaced = false;
      continue;
    }
    // Replaced: today's check shows another real vendor, or a later capture does without this one.
    const laterOther = captures.some((c) => c.date > e.last_seen && c.platforms.some((s) => real(s) && s.platform_id !== e.platform_id) && !c.platforms.some((s) => s.platform_id === e.platform_id));
    e.replaced = todaySet.size > 0 || laterOther;
  }
  return [...byId.values()].sort((a, b) => a.first_seen.localeCompare(b.first_seen) || a.platform_id.localeCompare(b.platform_id));
}

async function historyFor(domain, check, sigs) {
  const urls = [check.homepage];
  const booking = (check.pages ?? []).find((u) => u !== check.homepage && /(schedule|timetable|class|book|pric|membership|pass)/i.test(new URL(u).pathname));
  if (booking) urls.push(booking);
  const captures = [];
  for (const [n, url] of urls.entries()) {
    const q = new URL("https://web.archive.org/cdx/search/cdx");
    q.searchParams.set("url", url.replace(/^https?:\/\//, ""));
    q.searchParams.set("output", "json");
    q.searchParams.set("fl", "timestamp,original");
    q.searchParams.set("filter", "statuscode:200");
    q.searchParams.set("from", String(FIRST_YEAR));
    q.searchParams.set("collapse", "timestamp:4");
    const cdx = await get(q.toString());
    await sleep(PAUSE_MS);
    // No answer from the index is not "no history": leave the site unread so a later run tries again.
    if (cdx.status !== 200) throw new Error(`archive index ${cdx.status || cdx.error || "no answer"}`);
    if (!cdx.text.trim().startsWith("[") && cdx.text.trim() !== "") throw new Error("archive index answered with a page, not data");
    // Homepage: oldest, middle, newest. Booking page: oldest and newest.
    for (const cap of thinCaptures(parseCdx(cdx.text), n === 0 ? 3 : 2)) {
      const capture = `https://web.archive.org/web/${cap.timestamp}/${cap.original}`;
      const raw = await get(`https://web.archive.org/web/${cap.timestamp}id_/${cap.original}`, 2);
      await sleep(PAUSE_MS);
      // A capture the archive did not serve is not "no vendor": leave the site for the next run.
      if (raw.status === 0 || raw.status === 429 || raw.status >= 500) throw new Error(`capture ${raw.status || raw.error || "no answer"}`);
      if (raw.status !== 200 || !raw.text) continue;
      const items = vendorCandidates(raw.text, cap.original);
      const platforms = detectSoftware(items, sigs, { observedOn: dateOf(cap.timestamp) }).map((s) => ({
        platform_id: s.platform_id,
        role: s.role,
        detected_via: s.detected_via,
        evidence: s.evidence,
      }));
      captures.push({ date: dateOf(cap.timestamp), capture, page: url, platforms });
    }
  }
  const todayIds = (check.platforms ?? []).filter((x) => x.role !== "website").map((x) => x.platform_id);
  return {
    version: HISTORY_VERSION,
    read_on: new Date().toISOString().slice(0, 10),
    captures_read: captures.length,
    years: [...new Set(captures.map((c) => c.date.slice(0, 4)))].sort(),
    platforms: summarize(captures, todayIds),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;
  const software = JSON.parse(await readFile(p("src", "data", "taxonomy", "studio-software.json"), "utf8"));
  const hints = JSON.parse(await readFile(p("src", "data", "directory", "detect-hints.json"), "utf8"));
  const sigs = compileSignatures(withHints(software, hints));
  const checks = JSON.parse(await readFile(p("data", "directory", "site-checks.json"), "utf8")).sites;
  const outPath = p("data", "directory", "site-history.json");
  const out = existsSync(outPath)
    ? JSON.parse(await readFile(outPath, "utf8"))
    : { note: "Vendors seen in dated public captures of each studio's own pages. Written by scripts/directory/site-history.mjs.", sites: {} };

  const queue = Object.entries(checks)
    .filter(([d, c]) => c.status === "ok" && (force || (out.sites[d]?.version ?? 0) < HISTORY_VERSION))
    .slice(0, limit);
  console.log(`Reading history for ${queue.length} sites (budget ${BUDGET_MIN} min).`);
  // One probe first: if the archive does not answer this runner, stop without writing anything.
  const t0 = Date.now();
  const probe = await get("https://web.archive.org/cdx/search/cdx?url=example.com&output=json&limit=1", 2);
  console.log(`archive probe: status ${probe.status}${probe.error ? ` (${probe.error})` : ""} in ${Math.round((Date.now() - t0) / 1000)}s`);
  if (probe.status !== 200) {
    console.log("The archive did not answer from this runner; history skipped this run.");
    return;
  }
  const deadline = Date.now() + BUDGET_MIN * 60_000;
  const save = async () => {
    out.sites = Object.fromEntries(Object.entries(out.sites).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(outPath, JSON.stringify(out, null, 1) + "\n");
  };
  let i = 0;
  let done = 0;
  let failures = 0;
  async function worker() {
    while (i < queue.length && Date.now() < deadline) {
      const [domain, check] = queue[i++];
      try {
        const h = await historyFor(domain, check, sigs);
        out.sites[domain] = h;
        const ids = h.platforms.filter((x) => x.role !== "website").map((x) => `${x.platform_id}${x.replaced ? " (past)" : ""}`);
        console.log(`${domain}: ${h.captures_read} captures${ids.length ? `, ${ids.join(", ")}` : ""}`);
        failures = 0;
      } catch (e) {
        console.log(`${domain}: ${e.message}`);
        // Several in a row means the archive is turning this runner away: wait, then stop if it persists.
        if (++failures === 5) {
          console.log("Five failures in a row; pausing 5 minutes.");
          await sleep(300_000);
        } else if (failures >= 10) {
          console.log("The archive keeps refusing; stopping this run.");
          break;
        }
      }
      done++;
      // Save as we go, so a run cut short keeps what it read.
      if (done % 20 === 0) {
        await save();
        console.log(`${done}/${queue.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  // Drop entries an older version wrote when the index never answered.
  for (const [d, v] of Object.entries(out.sites)) if ((v.version ?? 0) < HISTORY_VERSION && !v.captures_read) delete out.sites[d];
  await save();
  const replaced = Object.values(out.sites).filter((s) => s.platforms?.some((x) => x.replaced)).length;
  console.log(JSON.stringify({ read: done, left: queue.length - i, sites_with_past_software: replaced }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
