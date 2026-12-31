import { describe, expect, it } from "vitest";
import { type DirectoryStudio, cardPlaceLine, facets, sharedNameSlugs, filterStudios, softwareLine, styleFacet, updateMailto, readWhereYogaLive, whereYogaStudio, whereYogaTown, STYLES, PLATFORMS } from "./directory";

const base: DirectoryStudio = {
  slug: "sun-yoga-austin",
  name: "Sun Yoga",
  brand: null,
  business_type: "yoga_studio",
  status: "open",
  is_active: true,
  status_note: null,
  opened_year: null,
  closed_year: null,
  address: { area: "Zilker", locality: "Austin", region_code: "TX", region_name: "Texas", country_code: "US", country_name: "United States" },
  geo: null,
  links: { website: "https://sunyoga.com", instagram: "sunyoga", facebook: null, youtube: null, tiktok: null, booking: null },
  description: "Sun Yoga is a yoga studio in Zilker, Austin, TX.",
  styles: ["power-vinyasa"],
  levels: [],
  software: { current: [{ platform_id: "arketa", role: "system_of_record", verified: false }], previous: [{ platform_id: "mindbody", role: "system_of_record", verified: false }] },
  offers: { teacher_training: null, on_demand: null, retreats: null, drop_in: null },
  map_ref: "https://www.openstreetmap.org/node/1",
  last_refreshed_at: "2026-11-10T09:00:00Z",
  last_verified_at: null,
} as DirectoryStudio;

const closed: DirectoryStudio = {
  ...base,
  slug: "old-yoga-seattle",
  name: "Old Yoga",
  status: "permanently_closed",
  is_active: false,
  address: { ...base.address, area: null, locality: "Seattle", region_code: "WA", region_name: "Washington" },
  styles: ["yin"],
  software: { current: [], previous: [{ platform_id: "mindbody", role: "system_of_record", verified: false }] },
};

describe("studio directory", () => {
  it("adds the street only to cards whose name and city another listing shares", () => {
    const a = { ...base, slug: "club-a", name: "Club Pilates", address: { ...base.address, area: null, street: "601 West 57th Street" } } as DirectoryStudio;
    const b = { ...base, slug: "club-b", name: "Club Pilates", address: { ...base.address, area: null, street: null } } as DirectoryStudio;
    const shared = sharedNameSlugs([a, b, base]);
    expect([...shared].sort()).toEqual(["club-a", "club-b"]);
    expect(cardPlaceLine(a, shared, true)).toBe("Austin, TX · 601 West 57th Street");
    expect(cardPlaceLine(b, shared, true)).toBe("Austin, TX");
    expect(cardPlaceLine(a, shared, false)).toBe("Austin, TX");
    expect(cardPlaceLine({ ...base, address: { ...base.address, street: "1 Main St" } } as DirectoryStudio, shared, true)).toBe("Zilker, Austin, TX");
  });


  const wy = { studios: { "sun-yoga-austin": "/listing/sun-yoga-austin/", "old-yoga-seattle": "/listing/old/" }, towns: { Austin: "/austin/", Denver: "/denver/", "Kansas City": "/kansas-city/" } };
  const liveFile = (links: object[], towns?: object[]) => readWhereYogaLive({ to: "tandava-studios", links, towns });
  const today = "2027-01-05";

  it("links a studio to its Where Yoga page, tagged so the visit is counted", () => {
    expect(whereYogaStudio(base, wy, null, today)).toEqual({
      href: "https://whereyoga.com/listing/sun-yoga-austin/?utm_source=tandava_site&utm_medium=referral&utm_campaign=tandava_also_useful&utm_content=link.same_as.austin",
      classTimes: false,
    });
    expect(whereYogaStudio(closed, wy, null, today)).toBeNull();
    expect(whereYogaStudio({ ...base, status: "temporarily_closed" }, wy, null, today)).toBeNull();
    expect(whereYogaStudio(base, { ...wy, studios: {} }, null, today)).toBeNull();
  });

  it("says class times only while Where Yoga shows them", () => {
    const until = (d: string) => whereYogaStudio(base, wy, liveFile([{ path: "/listing/sun-yoga-austin/", times_until: d }]), today);
    expect(until("2027-01-10")?.classTimes).toBe(true);
    expect(until("2027-01-10")?.href.endsWith("#schedule")).toBe(true);
    expect(until("2027-01-05")?.classTimes).toBe(false);
    expect(until("2027-01-04")?.classTimes).toBe(false);
  });

  it("drops the link when Where Yoga no longer has the page, and ignores a file it can't trust", () => {
    expect(whereYogaStudio(base, wy, liveFile([{ path: "/listing/other/" }]), today)).toBeNull();
    for (const bad of [null, "<html>", {}, { to: "tandava-studios", links: [] }, { to: "x", links: [{ path: "/a/" }] }]) expect(readWhereYogaLive(bad)).toBeNull();
  });

  it("points to the town someone picked or typed, when a studio there is on both sites", () => {
    const rows = [base, closed];
    const town = (f: object, results = 1, live = null as ReturnType<typeof liveFile>) => whereYogaTown(rows, f, results, wy, live, today);
    expect(town({ city: "Austin" })).toMatchObject({ town: "Austin", classTimes: false });
    expect(town({ city: "Austin" })?.href).toContain("https://whereyoga.com/austin/?");
    expect(town({ q: " austin " })?.town).toBe("Austin");
    expect(town({})).toBeNull();
    expect(town({ city: "Seattle" })).toBeNull();
    expect(whereYogaTown([{ ...base, slug: "not-shared" }], { city: "Austin" }, 1, wy, null, today)).toBeNull();
    expect(town({ city: "Austin" }, 1, liveFile([{ path: "/x/" }], [{ path: "/austin/", times_until: "2027-01-10" }]))?.classTimes).toBe(true);
    expect(town({ city: "Austin" }, 1, liveFile([{ path: "/x/" }], [{ path: "/denver/" }]))).toBeNull();
    expect(town({ city: "Austin" }, 1, liveFile([{ path: "/x/" }]))?.town).toBe("Austin");
  });

  it("a search with no results offers a town Where Yoga covers, by its whole name", () => {
    const none = (q: string) => whereYogaTown([base], { q }, 0, wy, null, today)?.town;
    expect(none("yoga in Denver")).toBe("Denver");
    expect(none("kansas city")).toBe("Kansas City");
    expect(none("kansas")).toBeUndefined();
    expect(none("denverish")).toBeUndefined();
    expect(none("")).toBeUndefined();
  });

  it("taxonomy loads", () => {
    expect(STYLES.length).toBeGreaterThan(50);
    expect(PLATFORMS.some((p) => p.id === "momence")).toBe(true);
  });

  it("hides closed studios unless asked", () => {
    expect(filterStudios([base, closed], {}).map((s) => s.name)).toEqual(["Sun Yoga"]);
    expect(filterStudios([base, closed], { show: "all" })).toHaveLength(2);
    expect(filterStudios([base, closed], { show: "archived" }).map((s) => s.name)).toEqual(["Old Yoga"]);
  });

  it("a hidden sub-style counts as its public parent", () => {
    expect(styleFacet("power-vinyasa")?.id).toBe("power");
    expect(filterStudios([base], { style: "power" })).toHaveLength(1);
  });

  it("software filter is about what a studio uses now", () => {
    expect(filterStudios([base], { software: "arketa" })).toHaveLength(1);
    expect(filterStudios([base], { software: "mindbody" })).toHaveLength(0);
    expect(filterStudios([base, closed], { software: "unknown", show: "all" }).map((s) => s.name)).toEqual(["Old Yoga"]);
  });

  it("filters by place and search words", () => {
    expect(filterStudios([base, closed], { region: "WA", show: "all" }).map((s) => s.name)).toEqual(["Old Yoga"]);
    expect(filterStudios([base], { q: "zilker power" })).toHaveLength(1);
  });

  it("facets count the other filters", () => {
    const f = facets([base, closed], { show: "all" });
    expect(f.city.map((o) => o.value).sort()).toEqual(["Austin", "Seattle"]);
  });

  it("software line uses the shared wording", () => {
    expect(softwareLine(base)).toBe("Booking via Arketa. Previously: Mindbody.");
    expect(softwareLine(closed)).toBe("Previously: Mindbody.");
  });

  it("update email links carry the listing", () => {
    const href = updateMailto("hello@purafieldstudio.com", base, "remove");
    expect(href.startsWith("mailto:hello@purafieldstudio.com?subject=")).toBe(true);
    expect(decodeURIComponent(href)).toContain("tandavastudio.com/studios/sun-yoga-austin");
  });
});
