import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSignatures, detectSoftware, matchUrl } from "./detect.mjs";
import { inferStyles, isStudioCandidate, statusOf, normalizePhone, instagramHandle, describe, businessType, baseDomain, hostOf } from "./normalize.mjs";
import { recordFromElement, dedupe, carryAll, carryHistory, recordFromSeed, toPublic, applySiteCheck, sameStudio, chainOf, chainListing, isPublic } from "./build-studios.mjs";
import { robotsAllows, vendorCandidates, checkSite } from "./site-check.mjs";
import { freshEnough } from "./osm-pull.mjs";
import { linkMap, prune, townMap } from "./where-yoga-links.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const software = read("../../src/data/taxonomy/studio-software.json");
const { styles } = read("../../src/data/taxonomy/styles.json");
const { markets } = read("./markets.json");
const sigs = compileSignatures(software);
const austin = markets.find((m) => m.id === "austin");
const ctx = { market: austin, fetchedAt: "2026-11-10T09:00:00Z", styles, styleById: new Map(styles.map((s) => [s.id, s])), sigs, observedOn: "2026-11-10" };

test("vendored taxonomy matches the pinned hashes", async () => {
  const { createHash } = await import("node:crypto");
  const source = read("../../src/data/taxonomy/SOURCE.json");
  for (const [file, hash] of Object.entries(source.files)) {
    const body = readFileSync(new URL(`../../src/data/taxonomy/${file}`, import.meta.url));
    assert.equal(createHash("sha256").update(body).digest("hex"), hash, file);
  }
});

test("booking links map to the right platform", () => {
  const cases = {
    "https://clients.mindbodyonline.com/classic/ws?studioid=1": "mindbody",
    "https://app.arketa.co/sunyoga/schedule": "arketa",
    "https://momence.com/Sun-Yoga/123": "momence",
    "https://www.eversports.de/s/the-yoga-studio": "eversports",
    "https://www.vagaro.com/sunyoga": "vagaro",
    "https://sunyoga.pike13.com/schedule": "pike13",
    "https://tandavastudio.com/s/sun-yoga": "tandava",
  };
  for (const [url, id] of Object.entries(cases)) assert.equal(matchUrl(url, sigs)?.platform.id, id, url);
  assert.equal(matchUrl("https://sunyoga.com", sigs), null);
  assert.equal(matchUrl("https://tandavastudio.com/discover", sigs), null);
});

test("a site builder is never shown as booking software", () => {
  const obs = detectSoftware([{ url: "https://sunyoga.squarespace.com", via: "map_listing_tag" }], sigs, { observedOn: "2026-11-10" });
  assert.equal(obs[0].role, "website");
});

test("styles: child style beats its parent, levels are not styles", () => {
  const ids = inferStyles("Black Swan Power Vinyasa", styles);
  assert.ok(ids.includes("power-vinyasa"), ids.join());
  assert.ok(!ids.includes("power"));
  assert.deepEqual(inferStyles("Crossfit Box", styles), []);
});

test("candidates, closures and contact normalization", () => {
  assert.ok(isStudioCandidate({ name: "Sun Yoga", sport: "yoga" }));
  assert.ok(!isStudioCandidate({ name: "Gold's Gym", leisure: "fitness_centre" }));
  assert.ok(isStudioCandidate({ name: "Gold's Gym", leisure: "fitness_centre", sport: "fitness;yoga" }));
  assert.equal(statusOf({ "disused:sport": "yoga", "was:name": "Old Yoga" }), "permanently_closed");
  assert.equal(statusOf({ sport: "yoga" }), "open");
  assert.equal(normalizePhone("(512) 555-0100", "US"), "+15125550100");
  assert.equal(normalizePhone("+1 512-555-0100 ext. 12", "US"), "+15125550100");
  assert.equal(normalizePhone("25125550100", "US"), null);
  assert.equal(normalizePhone("+1 512-555-010", "US"), null);
  assert.equal(normalizePhone("+44 20 7946 0100", "US"), "+442079460100");
  assert.equal(normalizePhone("093 696 8467", "TH"), "093 696 8467");
  assert.equal(instagramHandle("https://instagram.com/sunyoga_atx/"), "sunyoga_atx");
  assert.match(describe({ name: "Sun Yoga", business_type: "yoga_studio", address: { area: "Zilker", locality: "Austin", region_code: "TX", country_code: "US" } }), /Sun Yoga is a yoga studio in Zilker, Austin, TX\./);
});

const el = (id, tags) => ({ type: "node", id, lat: 30.26, lon: -97.74, tags: { sport: "yoga", ...tags } });

test("map element becomes a record with software from its booking tag", () => {
  const r = recordFromElement(el(1, { name: "Sun Yoga", website: "https://sunyoga.com", "reservation:website": "https://app.arketa.co/sunyoga", phone: "512-555-0100", "addr:city": "Austin", "addr:state": "TX" }), ctx);
  assert.equal(r.slug, "sun-yoga-austin");
  assert.equal(r.software.current[0].platform_id, "arketa");
  assert.equal(r.address.region_code, "TX");
  assert.equal(r.review_state, "published");
});

test("duplicates merge on website domain", () => {
  const a = recordFromElement(el(1, { name: "Sun Yoga", website: "https://sunyoga.com" }), ctx);
  const b = recordFromElement(el(2, { name: "Sun Yoga South", website: "https://www.sunyoga.com/south", "contact:instagram": "sunyoga" }), ctx);
  const out = dedupe([a, b], sigs);
  assert.equal(out.length, 1);
  assert.equal(out[0].links.instagram, "sunyoga");
});

test("chain locations that share a website stay separate", () => {
  const a = recordFromElement({ ...el(1, { name: "Club Pilates", website: "https://www.clubpilates.com/austin" }), lat: 30.26, lon: -97.74 }, ctx);
  const b = recordFromElement({ ...el(2, { name: "Club Pilates", website: "https://www.clubpilates.com/southlamar" }), lat: 30.23, lon: -97.79 }, ctx);
  assert.equal(dedupe([a, b], sigs).length, 2);
  const seed = { ...a, geo: null, name: "Sukha Yoga Oltorf" };
  assert.equal(sameStudio(seed, { ...a, geo: null, name: "Sukha Yoga Tarrytown" }), false);
  assert.equal(sameStudio({ ...a, geo: null, name: "Flow Yoga" }, { ...a, name: "Flow Yoga Westgate" }), true);
});

test("a switch moves the old platform to previous with an end date", () => {
  const prev = recordFromElement(el(1, { name: "Sun Yoga", "reservation:website": "https://clients.mindbodyonline.com/x" }), { ...ctx, observedOn: "2026-06-01" });
  const now = recordFromElement(el(1, { name: "Sun Yoga", "reservation:website": "https://app.arketa.co/sunyoga" }), ctx);
  carryHistory(now, prev, "2026-11-10");
  assert.deepEqual(now.software.current.map((s) => s.platform_id), ["arketa"]);
  assert.equal(now.software.previous[0].platform_id, "mindbody");
  assert.equal(now.software.previous[0].observed_to, "2026-11-10");
});

test("a hand-seeded studio keeps its first-seen date and software history across refreshes", () => {
  const seed = { name: "Sun Yoga", website: "https://sunyoga.com", source: "https://example.com/list" };
  const prev = recordFromSeed(seed, ctx);
  prev.software.previous = [{ platform_id: "mindbody", observed_to: "2026-10-01" }];
  const now = recordFromSeed(seed, { ...ctx, fetchedAt: "2026-12-04T00:00:00Z" });
  const added = recordFromSeed({ ...seed, name: "New Yoga" }, { ...ctx, fetchedAt: "2026-12-04T00:00:00Z" });
  carryAll([now, added], new Map([[prev.id, prev]]), "2026-12-04");
  assert.equal(now.first_seen_at, "2026-11-10T09:00:00Z");
  assert.equal(now.last_refreshed_at, "2026-12-04T00:00:00Z");
  assert.equal(now.software.previous[0].platform_id, "mindbody");
  assert.equal(added.first_seen_at, "2026-12-04T00:00:00Z");
});

test("public record hides internal fields and closed studios show history only", () => {
  const display = { show_phone: false, show_street_address: false };
  const open = toPublic(recordFromElement(el(1, { name: "Sun Yoga", phone: "512-555-0100", email: "x@sunyoga.com", "addr:street": "Main St", "reservation:website": "https://app.arketa.co/s" }), ctx), display);
  assert.equal(open.phone, undefined);
  assert.equal(open.email, undefined);
  assert.equal(open.address.street, undefined);
  assert.equal(open.software.current[0].platform_id, "arketa");
  const closed = toPublic(recordFromElement(el(2, { sport: undefined, "disused:sport": "yoga", "was:name": "Old Yoga", "reservation:website": "https://clients.mindbodyonline.com/x" }), ctx), display);
  assert.equal(closed.is_active, false);
  assert.equal(closed.links.booking, null);
  assert.deepEqual(closed.software.current, []);
  assert.equal(closed.software.previous[0].platform_id, "mindbody");
  assert.equal(toPublic(recordFromElement(el(3, { name: "A", phone: "512-555-0100" }), ctx), { show_phone: true }).phone, "+15125550100");
});

test("Ubud seeds build, and map data merges into them", () => {
  const ubud = markets.find((m) => m.id === "ubud");
  const seeds = read("../../data/directory/seeds.json").studios;
  const uctx = { ...ctx, market: ubud };
  const recs = seeds.map((s) => recordFromSeed(s, uctx));
  assert.equal(recs.filter(Boolean).length, seeds.length);
  const barn = recs.find((r) => r.name === "Yoga Barn");
  assert.equal(barn.address.locality, "Ubud");
  assert.equal(barn.address.country_code, "ID");
  assert.equal(barn.address.region_name, "Bali");
  assert.ok(barn.styles.includes("vinyasa"));
  assert.match(barn.description, /Ubud, Indonesia\.$/);
  const osm = recordFromElement({ type: "node", id: 9, lat: -8.52, lon: 115.26, tags: { name: "The Yoga Barn", sport: "yoga", website: "https://www.theyogabarn.com/", "addr:city": "Gianyar" } }, uctx);
  const [merged] = dedupe([osm, barn], sigs);
  assert.equal(merged.id, "osm-node-9");
  assert.equal(merged.address.locality, "Ubud");
  assert.ok(merged.sources.some((x) => x.type === "manual"));
});

test("gyms that list yoga stay off the studio list, studios with gym-like words stay on", () => {
  assert.equal(businessType({ name: "Flushing YMCA", sport: "yoga" }, []), "gym_with_yoga");
  assert.equal(businessType({ name: "Round Rock Krav Maga & Kick Boxing", sport: "yoga" }, []), "gym_with_yoga");
  assert.equal(businessType({ name: "Yogis & Yoginis", leisure: "sports_centre", sport: "yoga" }, []), "yoga_studio");
  assert.equal(businessType({ name: "Absolute Studio", leisure: "sports_centre", sport: "yoga;pilates" }, []), "multi_discipline_studio");
  assert.equal(isStudioCandidate({ name: "& Fitness", sport: "yoga" }), false);
});

test("Nosara seeds are listed even though map data has none", () => {
  const seeds = JSON.parse(readFileSync(new URL("../../data/directory/seeds.json", import.meta.url))).studios;
  const nosara = seeds.filter((s) => s.market === "nosara");
  assert.ok(nosara.length >= 10);
  assert.ok(nosara.every((s) => s.source && (s.website || s.instagram)));
});

test("robots.txt: our agent group wins, longest rule wins, empty Disallow allows", () => {
  assert.equal(robotsAllows("", "/"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/"), false);
  assert.equal(robotsAllows("User-agent: *\nDisallow:", "/"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /admin", "/"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /\n\nUser-agent: TandavaStudioDirectory\nAllow: /", "/"), true);
  assert.equal(robotsAllows("User-agent: TandavaStudioDirectory\nDisallow: /\n\nUser-agent: *\nAllow: /", "/"), false);
});

test("site check finds vendors in links, iframes and scripts, and respects robots", async () => {
  const html = `<a href="https://clients.mindbodyonline.com/classic/ws?studioid=123">Book</a>
    <iframe src="https://momence.com/u/some-studio"></iframe>
    <script src="https://widgets.healcode.com/javascripts/healcode.js"></script>
    <a href="/about">About</a>`;
  const found = vendorCandidates(html, "https://studio.example/");
  assert.ok(found.some((f) => f.via === "iframe"));
  assert.ok(found.some((f) => f.via === "script_fingerprint"));
  assert.ok(found.every((f) => !f.url.includes("?")), "query strings are never kept");

  const pages = { "https://studio.example/robots.txt": { status: 404, text: "" }, "https://studio.example/": { status: 200, text: html } };
  const fetcher = async (url) => ({ ...pages[url], finalUrl: url });
  const res = await checkSite("https://studio.example/schedule", sigs, { today: "2026-11-10", fetcher });
  assert.equal(res.status, "ok");
  assert.ok(res.platforms.some((p) => p.platform_id === "mindbody"));

  const blocked = await checkSite("https://studio.example/", sigs, {
    today: "2026-11-10",
    fetcher: async (url) => ({ status: 200, text: url.endsWith("robots.txt") ? "User-agent: *\nDisallow: /" : html, finalUrl: url }),
  });
  assert.equal(blocked.status, "robots_disallowed");
  assert.equal(blocked.platforms.length, 0);
});

test("a site check adds software with the homepage as its source", () => {
  const rec = { sources: [{ type: "openstreetmap", ref: "node/1" }], software: { current: [], previous: [] } };
  applySiteCheck(rec, {
    status: "ok",
    checked_on: "2026-11-10",
    homepage: "https://studio.example/",
    platforms: [{ platform_id: "momence", role: "system_of_record", detected_via: "iframe", evidence: "https://momence.com/u/x", confidence: 0.95 }],
  });
  assert.equal(rec.software.current[0].platform_id, "momence");
  assert.equal(rec.sources[rec.software.current[0].source].ref, "https://studio.example/");
  applySiteCheck(rec, { status: "timeout", platforms: [] });
  assert.equal(rec.software.current.length, 1);
});

test("robots.txt wildcards only block what they match", () => {
  const sq = "User-agent: *\nDisallow: /config\nDisallow: /*?author=*\nDisallow: /*&tag=*\nDisallow: /search\n";
  assert.equal(robotsAllows(sq, "/"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /*", "/"), false);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /$", "/"), false);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /$", "/about"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /*.pdf$", "/"), true);
});

test("marketplace and ticketing links stay internal until confirmed", () => {
  const [c] = detectSoftware([{ url: "https://classpass.com/studios/x", via: "booking_link_domain" }], sigs, {});
  assert.equal(c.platform_id, "classpass");
  assert.ok(c.confidence < 0.9);
});

test("a lagging map mirror is not used", () => {
  const now = Date.parse("2026-11-10T20:00:00Z");
  assert.equal(freshEnough("2026-11-10T19:57:39Z", { now }), true);
  assert.equal(freshEnough("2026-06-01T08:52:28Z", { now }), false);
  assert.equal(freshEnough("2026-11-05T00:00:00Z", { now, previousBase: "2026-11-10T19:57:39Z" }), false);
  assert.equal(freshEnough(null, { now }), false);
});

test("whereyoga.com links: only studios we show, only listing paths, never an empty file", () => {
  const studios = [{ id: "a", slug: "a-austin" }, { id: "b", slug: "b-austin" }, { id: "c", slug: "c-austin" }];
  const shown = new Set(["a-austin", "c-austin"]);
  const links = [{ id: "a", path: "/listing/a/" }, { id: "b", path: "/listing/b/" }, { id: "c", path: "https://evil.example/" }, { id: "gone", path: "/listing/x/" }];
  assert.deepEqual(linkMap({ to: "tandava-studios", links }, studios, shown), { "a-austin": "/listing/a/" });
  assert.throws(() => linkMap({ to: "tandava-studios", links: [] }, studios, shown));
  assert.throws(() => linkMap({ error: "not found" }, studios, shown));
  assert.deepEqual(prune({ "a-austin": "/listing/a/", "old-austin": "/listing/old/" }, shown), { "a-austin": "/listing/a/" });
});

test("whereyoga.com towns: names and paths only, and an older file without them keeps our copy", () => {
  const towns = [{ label: "Ubud", path: "/ubud/", times_until: "2027-01-10" }, { label: "Austin", path: "/austin/" }, { label: "Bad", path: "https://evil.example/" }];
  assert.deepEqual(townMap({ towns }), { Austin: "/austin/", Ubud: "/ubud/" });
  assert.equal(townMap({ links: [] }), null);
});

test("whereyoga.com links in the repo point at studios we show", () => {
  const { studios: map, towns } = read("../../src/data/directory/where-yoga.json");
  for (const path of Object.values(towns)) assert.match(path, /^\/[a-z0-9-]+\/$/);
  const slugs = new Set(read("../../src/data/directory/studios.public.json").map((s) => s.slug));
  for (const [slug, path] of Object.entries(map)) {
    assert.ok(slugs.has(slug), slug);
    assert.match(path, /^\/listing\/[a-z0-9-]+\/$/);
  }
});

test("brands at the location threshold are kept but not listed; sponsored and exempt brands are shown", () => {
  const chains = {
    min_locations: 6,
    brands: [
      { id: "big-pilates", name: "Big Pilates", match: { domains: ["bigpilates.com"], names: ["Big Pilates"] }, locations: 900, listing: "hidden" },
      { id: "flow-local", name: "Flow Local", markets: ["austin"], locations: 12, listing: "hidden" },
      { id: "swan", name: "Swan Yoga", locations: 10, listing: "exempt" },
      { id: "featured-yoga", name: "Featured Yoga", locations: 40, listing: "sponsored" },
      { id: "small", name: "Small Yoga", locations: 5, listing: "hidden" },
    ],
  };
  const rec = (name, extra = {}) => ({ name, brand: null, market: "austin", links: { website_domain: null }, review_state: "published", status: "open", business_type: "yoga_studio", ...extra });
  // Domain, brand tag and name prefix all match; a name-only match respects markets.
  assert.equal(chainOf(rec("Totally Different", { links: { website_domain: "bigpilates.com" } }), chains)?.id, "big-pilates");
  assert.equal(chainOf(rec("Studio X", { brand: "Big Pilates" }), chains)?.id, "big-pilates");
  assert.equal(chainOf(rec("Big Pilates Downtown"), chains)?.id, "big-pilates");
  assert.equal(chainOf(rec("Flow Local", { market: "seattle" }), chains), null);
  assert.equal(chainOf(rec("Neighborhood Yoga"), chains), null);
  // Listing state and the public filter.
  const hidden = { ...rec("Big Pilates"), ...chainListing(rec("Big Pilates"), chains) };
  assert.deepEqual([hidden.chain, hidden.listing], ["big-pilates", "hidden"]);
  assert.equal(isPublic(hidden), false);
  const exempt = { ...rec("Swan Yoga"), ...chainListing(rec("Swan Yoga"), chains) };
  assert.equal(isPublic(exempt), true);
  const sponsored = { ...rec("Featured Yoga"), ...chainListing(rec("Featured Yoga"), chains) };
  assert.equal(isPublic(sponsored), true);
  // Below the threshold the entry has no effect.
  assert.deepEqual(chainListing(rec("Small Yoga"), chains), { chain: null, listing: null });
  // Only a sponsored listing carries the label into the public record.
  const el1 = recordFromElement(el(91, { name: "Featured Yoga" }), ctx);
  assert.equal(toPublic({ ...el1, listing: "sponsored" }, {}).sponsored, true);
  assert.equal(toPublic({ ...el1, listing: "exempt" }, {}).sponsored, undefined);
});

test("no studio of a hidden chain is in the public file", () => {
  const chains = read("../../data/directory/chains.json");
  const pub = read("../../src/data/directory/studios.public.json");
  const shown = pub.filter((s) => {
    const { listing } = chainListing({ ...s, market: null, links: { website_domain: baseDomain(hostOf(s.links.website)) } }, chains);
    return listing === "hidden";
  });
  assert.deepEqual(shown.map((s) => s.slug), []);
});
