# Competitive Analysis

Competitor briefs for Tandava. One file per competitor, named after the company.

## Index

| Competitor | Type | Verdict | Last updated |
|---|---|---|---|
| [Mangomint](MANGOMINT.md) | Adjacent (appointment-first salon/spa/medspa) | Not a direct competitor. Design benchmark and flank threat. | 2026-10-07 |
| [Vibefam](VIBEFAM.md) | Direct boutique studio management | HIGH threat. Published tiers, migration, success manager, read-only MCP. Booking plan included. | 2026-12-20 |

### Not yet written

| Competitor | Type | Priority |
|---|---|---|
| Mindbody | Direct, incumbent | High |
| Momence | Direct | High |
| Arketa | Direct | High |
| Walla | Direct | Medium |
| WellnessLiving | Direct | Medium |
| Punchpass | Direct, small-studio | Medium |
| Wodify | Adjacent (CrossFit/box) | Low |
| Acuity / Calendly | Substitute (appointments only) | Low |
| Spreadsheet + Venmo | Substitute (non-consumption) | Medium |

## Brief structure

Every brief uses the same sections so they stay comparable:

0. Verification limits (what could not be checked, and confidence levels)
1. The uncomfortable finding up front (is this even a competitor)
2. Company and positioning (with extracted positioning statement)
3. Pricing (current, with historical noted as stale)
4. Feature comparison — **two** matrices: designed scope, and verified capability
5. Strengths and weaknesses, both sides
6. Opportunities
7. Threats, including the nightmare scenario
8. Strategic implications: build / deprioritize / differentiate vs parity / do-not-say
9. What to monitor
10. Open questions

## Rules

- **Two matrices, always.** Scope comparison flatters us because Tandava has broad design work and
  thin verification. Publishing scope alone produces a comparison that does not survive a trial.
  Rate Tandava on what is verified end-to-end, per `docs/HOSTED_PRODUCT_REVIEW.md` release labels:
  demonstrated UI, backend foundation, verified end-to-end, planned.
- **Be honest about competitor strengths.** A brief where we win everything is useless.
- **Cite the source and the date.** Pricing and feature pages change quarterly. Mark confidence as
  High (vendor docs), Medium (multiple third-party reviews), or Low (inferred).
- **Note egress blocks.** Several vendor and review domains are blocked by the network egress proxy
  in cloud sessions. Say so in section 0 rather than quietly working around it.
- **The "so what" is the point.** Section 8 is the deliverable. Everything above it is evidence.

## What came out of the Mangomint brief

Competitive briefs are only worth the decisions they produce. These are the Mangomint brief's:

| Recommendation | Where it went |
|---|---|
| Separate messaging per product and audience; stop leading with open source everywhere | [docs/positioning/AUDIENCES.md](../positioning/AUDIENCES.md) |
| Promote login-free booking to Tier 1 and build it | [PRD-020](../prd/PRD-020-express-booking.md), implemented (Phase 1) |
| Own the class-native-plus-appointment-capable position | [PRD-021](../prd/PRD-021-privates-and-appointments.md) |
| Per-seat pricing is the enemy, but the per-location part is worth borrowing | [docs/roadmap/PRICING_MODELS.md](../roadmap/PRICING_MODELS.md) |

## Related

- `docs/roadmap/COMPETITOR_ISSUES_PRIORITY.md` — prioritized competitor pain points driving roadmap
  and SEO landing pages
- `docs/HOSTED_PRODUCT_REVIEW.md` — honest internal assessment of what Tandava actually does
- `docs/FEATURE_INDEX.md` — feature status (Built / UI Only / Schema / Planned)
