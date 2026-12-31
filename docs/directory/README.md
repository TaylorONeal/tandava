# Studio Directory docs

The public studio directory for tandavastudio.com (`/studios`): a positive,
factual list of yoga studios built from their own public websites, showing
status and current/previous booking software, linking out. Not a review
site. Live at tandavastudio.com/studios since 2026-11-24, not indexed by search
engines yet. The docs below began as the spec, so check the code for what is built.

| Doc | What it is |
|---|---|
| [PRD-028](../prd/PRD-028-studio-directory.md) | The product spec: pages, tiers, rollout phases SD0 to SD5, gates |
| [SHARED-CORE.md](SHARED-CORE.md) | Directory schema, attribute tiers, status vocabulary and publication gates |
| [BOOKING-PLATFORMS.md](BOOKING-PLATFORMS.md) | Vendor taxonomy (shared seed list) + detection fingerprints + the platform history model |
| [SCRAPING-PLAN.md](SCRAPING-PLAN.md) | Collection pipeline, sources, politeness and legal gates, accuracy rules |
| [TASKS.md](TASKS.md) | The ordered task board with acceptance lines and decision gates |

Start with the PRD. The one-sentence version of the whole design: sourced
records stay separate from first-party studio records, every published fact
carries its source, and a human approves every page before it is public.

## Where the data lives and who copies it

The directory is files in git, not database tables. Production has no
`directory_*` tables; the ones in SHARED-CORE.md are a spec.

| File | Role |
|---|---|
| `data/directory/seeds.json`, `raw/` | Inputs: hand-picked studios and OpenStreetMap pulls |
| `data/directory/overrides.json`, `suppressions.json` | Decisions by a person: corrections, and removals on request |
| `data/directory/chains.json` | Brands with 6 or more open locations, each with its count, source and date. Their studios stay in `studios.json` and are not shown |
| `data/directory/site-checks.json` | What the site checker read on each studio's own site: pages, vendors, public facts, plus a `rendered` result from a headless browser when plain HTML showed no vendor |
| `data/directory/site-history.json` | Vendors seen in dated Internet Archive captures of each studio's pages, read once per site. Source of `software.previous` |
| `src/data/directory/detect-hints.json` | Vendor domains this directory recognizes beyond the pinned taxonomy, each with evidence. Move them upstream when the taxonomy is next copied |
| `data/directory/studios.json` | The built list, with sources and dates. Other projects copy this one |
| `src/data/directory/studios.public.json` | What `/studios` shows, built from the list |
| `src/data/taxonomy/` | Pinned copy of a shared taxonomy. Do not edit here; `SOURCE.json` has the hashes |

Other directory sites, whereyoga.com among them, copy records from
`studios.json`. Copies are one way and nothing updates on its own, so:

- **Keep `id` stable.** It is how a copy finds its record again. Never rename or reuse one.
- **Keep `sources` and the dates with each record.** Records from OpenStreetMap
  stay under ODbL wherever they go, with attribution.
- **Record a removal request in `suppressions.json`**, with the `id`, and tell the
  sites that copy the list. `review_state: suppressed` is an editorial choice
  ("not a studio", "duplicate") and is not a removal request.
- **Say so in the pull request** when a field is renamed or dropped.
- **Chains:** every record in `studios.json` has `chain` (a `chains.json` id or
  null) and `listing` (`hidden`, `exempt`, `sponsored` or null). `hidden` records
  are left out of `/studios`; a site that copies the list decides for itself
  whether to show them. `sponsored` listings show a Sponsored label. Recheck a
  brand's count when it is close to the line.

## Booking software, current and past

Every studio record has `software.current` and `software.previous`, each an
observation with the vendor id, how it was seen, the evidence URL and the
dates (`observed_from`, `observed_to`). The monthly refresh fills them:

1. **Site check** (`site-check.mjs`, `crawl.mjs`): the homepage plus up to 8 of
   the studio's own Schedule, Book, Pricing, Membership, Sign in and Gift card
   pages that robots.txt allows; a branded booking subdomain or a short link
   gets one request. Every link, iframe and script is matched to a vendor.
2. **Rendered check** (`site-render.mjs`): sites with no vendor in plain HTML are
   opened in headless Chromium, and the hosts the page loads from are matched.
3. **History** (`site-history.mjs`): once per site, Internet Archive captures of
   the homepage (oldest, middle, newest) and the first booking page (oldest,
   newest), one request every few seconds. A vendor that a later capture or
   today's check shows replaced becomes `previous`, with its first and last
   capture dates. Sites that block the checker are never read through an
   archive. A request the archive does not answer leaves the site unread for
   the next run, and ten refusals in a row end the step. In Dec 2026 the
   archive refused GitHub's runners after a few requests, so this mostly waits.
4. **Build** (`build-studios.mjs`): a vendor moves to `previous` with
   `observed_to` only when this month's check shows a different booking vendor
   in its place. A vendor not seen this time (a widget that did not load, a
   site that timed out) stays current, and a site builder is never past
   booking software. Nothing is overwritten.

A studio whose own site says it books by phone, message or at the door, with
no vendor on any page read, gets `none` ("No online booking"), which gives way
to a vendor if one shows up later. Studios with nothing found show no software
line at all; `/studios` never says "not detected". A homepage that is now
parked, for sale or gambling spam sets the studio's status to `unknown`, which
hides it until the studio or a hand override says otherwise. The same checks
fill blank Instagram, Facebook, phone, street and styles (only when the pages
name eight or fewer) from the studio's own pages; a
map or hand value is never replaced, and a site shared by several locations
gives no street or phone. `unmatched_hosts` in `site-checks.json` lists
third-party hosts seen on booking pages that match no vendor yet: review it
and add a hint with evidence.

Studios with a Tandava account are separate: they live in the database
(`public.studios`), are private to the studio, and are never copied into these files.

## Links with whereyoga.com

A studio listed on both sites gets a link on each page. whereyoga.com works out
the pairs and publishes them at `whereyoga.com/data/links/tandava-studios.json`:
our `id` and its page path. The monthly refresh runs
`scripts/directory/where-yoga-links.mjs`, which writes
`src/data/directory/where-yoga.json` (our slug to its page). No studio facts move
this way. If the file can't be read, the last copy stays. Clicks count as
`outbound_click` with placement `where_yoga`.
