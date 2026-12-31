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

Studios with a Tandava account are separate: they live in the database
(`public.studios`), are private to the studio, and are never copied into these files.

## Links with whereyoga.com

This directory lists studios. whereyoga.com, our travel guide, shows class times,
photos and maps. A link there appears only where someone needs that:

| Where | Line | Shown when |
|---|---|---|
| A studio's page | "See Sun Yoga on Where Yoga", or "See class times for Sun Yoga" | It is open here and has a page there |
| `/studios` with one city picked or typed | "See yoga in Austin on Where Yoga" | whereyoga.com has that town, and a studio listed here in it |
| `/studios` with no results | "Our travel guide covers Denver" | The search names a town whereyoga.com covers |

whereyoga.com works out which studios are on both sites (same website, door number or
map point, never the name alone) and publishes them at
`whereyoga.com/data/links/tandava-studios.json`: our `id`, its page path, its town
pages, and the last day a page shows class times.

- **Our copy:** the monthly refresh runs `scripts/directory/where-yoga-links.mjs`, which
  writes page addresses to `src/data/directory/where-yoga.json`. No studio facts move
  this way. If the file can't be read, the last copy stays.
- **Live:** a page with one of these links also reads the file in the browser
  (`src/hooks/useWhereYogaLive.ts`, no cookies). A studio that whereyoga.com has hidden
  or renamed loses its link, and "class times" shows only while they are there. If the
  read fails, the link stays without those words.

Clicks count as `outbound_click` with placement `where_yoga`, `where_yoga_town` or
`where_yoga_no_results`.
