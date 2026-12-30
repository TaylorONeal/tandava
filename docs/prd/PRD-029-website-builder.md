# PRD-029 · Tandava Website Builder

**Proposed · documentation only.** The builder, portable website export, managed custom domains and assisted drafting described here are release targets. This document makes no deployment or schema change. See the [roadmap](../ROADMAP.md), [booking links and widget requirements](PRD-026-booking-links-and-widget-install.md) and [hosted and open-source boundary](../HOSTED_AND_OPEN_SOURCE.md#website-builder-and-hosting).

## What a studio should be able to do

An owner can publish accurate class information under a recognizable brand, correct a mistake without losing the previous version, and take the site elsewhere. A visitor can identify the studio, location, local time, price and booking destination before leaving the page. A studio with an existing site can keep it.

For example, an owner starts with a schedule and directions, chooses a theme, checks the phone preview and publishes without appearing in Discover. Later the owner moves the site to another host. The same class link still opens the right occurrence. If the schedule service goes offline, directions remain readable and the page says availability is unavailable.

### Four publishing choices

| Choice | What the owner controls | What must keep working |
| --- | --- | --- |
| Shared address or optional studio subdomain | Start from the existing `/s/:slug` storefront. Add site pages under a collision-checked namespace. A configured operator may also offer a one-label subdomain. | One canonical address per page. Preserve existing booking and account paths. |
| Managed custom domain | Prove control of a hostname, review the mapping, then switch the canonical address once TLS and routing pass. | Keep a tested shared-address fallback. Detaching the domain must remove the tenant binding. |
| Existing website | Copy a class link or a schedule embed. Include a plain link for hosts that block scripts or frames. | Opening a class carries the correct studio and occurrence into a top-level booking page. |
| Portable static ZIP | Download rendered pages, editable content, authorized assets, theme files, instructions and license materials. Choose the hosted or a self-hosted booking backend. | Static information works without an editor account. Fresh availability and transactions still require a reachable service. |

**Website only** is a booking choice across these options. Allow informational pages with no booking action, or an owner-approved HTTPS link clearly labeled with the external provider. Require separate authorization for that destination. Do not copy member details, redirect payment returns, claim a completed booking, scrape availability or imply a provider integration. A website can remain published with Tandava booking disabled.

## Evidence and gaps

Source baseline [bd34c63](https://github.com/TaylorONeal/tandava/commit/bd34c63281b1a0466476acdef88fed33c582b9ca). These are repository findings. Production settings, applied migrations, DNS, certificates and actual booking behavior require separate verification.

| Surface | Evidence in source | Consequence |
| --- | --- | --- |
| Public booking | [Routes](../../src/App.tsx), [StudioStorefront](../../src/pages/StudioStorefront.tsx), [booking provider](../../src/lib/backend/supabase.ts) and [ExpressBooking](../../src/pages/ExpressBooking.tsx) use `get_studio_storefront`, `get_public_schedule` and `get_public_occurrence`. [00050](../../supabase/migrations/00050_in_person_purchase_scope.sql) replaces the storefront definition. | Link to `/s/:slug/book/:occurrenceId`. The destination rechecks eligibility and availability. Keep the existing sign-in, booking, checkout and server confirmation flows. |
| Visibility | [PR #90](https://github.com/TaylorONeal/tandava/pull/90), [00038](../../supabase/migrations/00038_studio_page_live.sql) and [Settings](../../src/pages/manage/Settings.tsx) separate `page_live` from `discoverable`. [Share](../../src/pages/manage/ShareLinks.tsx) and [Embed](../../src/pages/manage/EmbedSettings.tsx) check page visibility. | The [embed guide](../guides/website-embed.md) and PRD-026 still imply listing is required. Verify saved settings and anonymous reads before correcting the instructions. |
| Embeds | [embed.js](../../public/embed.js) creates sandboxed frames. [EmbedSchedule](../../src/pages/embed/EmbedSchedule.tsx) builds occurrence links. [widget.js](../../public/widget.js) renders a custom element but uses a generic `/schedule` link or `#`. Both infer a waitlist from a computed full class. | An occurrence is lost in the custom element. A count alone cannot establish waitlist eligibility. A failed schedule read can look empty in the iframe and storefront. [EmbedEvent](../../src/pages/embed/EmbedEvent.tsx) opens a demo-only event route. |
| Editor | [LandingPages](../../src/pages/manage/LandingPages.tsx) initializes mock rows. The [wizard](../../src/components/landing-pages/LandingPageWizard.tsx) collects form values. [Live route rules](../../src/lib/hosted/studioRoutes.ts) omit `/manage/landing-pages`. | The roadmap's schema-ready entry describes a starting point. Treat the [landing-page walkthrough](../workflows/landing-pages-and-seo.md) as a demo guide until publication is verified. Keep sample content separate. |
| Storage | [00003](../../supabase/migrations/00003_workshops_landing_growth.sql) defines tenant-scoped `landing_pages`, slugs, metadata, ordered JSONB `content_blocks` and draft, published and archived states. [00046](../../supabase/migrations/00046_runtime_api_privileges.sql) resets runtime table grants. | The demo shows an expired state absent from the database enum. Define expiry as a publication rule. Existing status fields and policies do not establish a safe editor or revision history. Verify effective grants and row policies together. |
| Hosts | [Home](../../src/pages/Home.tsx) uses [studio-host.ts](../../src/lib/studio-host.ts) with optional `VITE_ROOT_DOMAIN`. [Domain rules](../../src/lib/hosted/domains.ts) from [PR #58](https://github.com/TaylorONeal/tandava/pull/58) require a unique active, verified match. | Host parsing cannot prove domain control. The pure resolver alone provides neither DNS verification nor certificate provisioning. |

### Visibility contract

The [visibility tests](../../supabase/tests/018_page_live.test.sql) cover current booking and listing behavior. Keep three decisions explicit. Site publication controls authored pages. Booking visibility controls Tandava storefront, schedule, embeds and booking access. Discover listing is a separate opt-in. Publishing, exporting or attaching a domain must never opt the studio into Discover.

| Booking page | Discover | Required outcome under 00038 |
| --- | --- | --- |
| Off | Off | No public Tandava booking. Independently published information may remain available. |
| On | Off | Direct booking links and embeds work without listing. |
| On | On | Eligible classes may appear in Discover. Turning listing off preserves the booking page. |
| Off | On | Invalid stored combination. Explain before enabling listing that the trigger enables booking. Turning booking off also clears listing. |

Unpublishing authored pages must not silently change booking or listing. Show the owner exactly which routes will remain accessible. Reserve existing paths such as `book` and `save-details`. An unpublished site must never fall through to another tenant.

## Delivery sequence and release gates

Each stage needs reproducible evidence on synthetic studios before it can be called available. Record the tested revision, configuration without secrets, observed result and recovery test. A failed gate holds that stage.

### P0 · Repair and verify booking surfaces

1. Trace `/manage/settings` → `/manage/share` and `/manage/embed` → anonymous page → selected occurrence. Exercise all visibility transitions, reload after saving, and verify direct public reads. Compare the [settings projection](../../src/lib/hosted/studioSettings.ts) and write grants with the deployed schema in an authorized environment. Test a user who teaches at one studio and owns another. Require the intended studio and server-side authorization before an edit. Check offering visibility explicitly because the storefront and schedule use different filters. Correct the embed guide and PRD-026 against verified behavior. Label sample metrics and demo-only routes in the landing-page walkthrough.
2. Give the custom element the same encoded occurrence destination as the iframe. Validate the configured application origin. Provide a usable ordinary link, a retry on failure and distinct loading, empty, unavailable and cancelled states. Check frame messages against both origin and source and bound dimensions.
3. Treat counts as snapshots. Never infer available seats or a waitlist from missing values, stale counts or a full class. Where eligibility is unknown, use “View class”. Keep credentials, waivers, account actions and payment entry on the trusted application. Use only the existing server-created checkout destination. Never accept payment URLs from a block, host parameter or model. Check the [checkout URL restrictions](../../src/lib/native/checkout.ts) and the express handoff separately. A return URL alone cannot confirm payment.

**Gate.** Test two synthetic studios on separate origins in Safari and Chrome, at 390 px and desktop width. Include blocked third-party storage, disabled scripts, interrupted loads, mismatched slugs and IDs, and stale embeds after booking is disabled. In an isolated test backend race two clients for the final seat, replay a transaction response and cancel a class during handoff. Confirm no double allocation, duplicate charge or false confirmation. Keep event registration out of scope until independently verified.

### P1 · Author, preview, publish and restore

Start with a home page, schedule, classes, instructors, locations, policies and contact details. Let an authorized owner choose a theme, edit sections, reorder them by keyboard, preview narrow and wide layouts, and compare a draft with the public revision. Offer distinct type scales, spacing, grids, palettes, image crops and navigation patterns. Enforce contrast, visible focus, meaningful headings, image alternatives, reduced motion and readable layouts at zoom.

- Define a versioned site manifest with locale, theme tokens, navigation and pages. Give each block a stable key, type, schema version and validated fields. Start with hero, rich text, image, teacher, location, schedule, pricing and action blocks. Reuse public catalog references scoped to the studio. Render only approved claims, current prices and consented testimonials. Never manufacture urgency, reviews or availability.
- Validate on the server. Sanitize rich text, restrict links and media types, inspect file contents and size, strip sensitive metadata, isolate uploads by tenant and reject executable markup. Keep drafts, member details, author IDs and storage credentials out of public responses. Enforce active studio permissions on every write and preview, including asset access.
- Use a shared renderer for owner previews, public HTML and exports. Store immutable revisions separately from the active publication. Record the studio, revision, actor and publication time in a private audit trail. Check the expected revision to prevent lost edits. Render and validate before atomically switching the published pointer. Support scheduled publish and expiry in studio time with explicit daylight-saving handling. Roll back by selecting a previously approved revision, revalidating its references and switching the pointer. Cancel stale jobs after rollback. Purge affected caches, sitemap entries and previews on withdrawal.
- Serve meaningful static HTML with one canonical URL per public page. Include accurate titles, descriptions and structured data only for visible facts. Exclude drafts, previews, expired pages and duplicate hosts from sitemaps. Use an approved replacement redirect or a gone response for expired pages. Never index previews or depend on robots directives for access control.

**Gate.** Prove tenant A cannot preview, edit, publish or fetch tenant B’s drafts or media, even with a copied URL. Test revoked access, concurrent edits, unsafe uploads, scheduled publication across a clock change, expiry, unpublish and rollback. Inspect HTML with scripts off. Verify keyboard and screen-reader navigation, broken media, long text and phone layouts. Enable a live editor route only after persistence and authorization pass.

### P2 · Export an independently hostable site

Build a ZIP from a selected approved revision. Include HTML, CSS, editable structured content, authorized local assets, relative links, a versioned manifest, checksums, rebuild instructions, notices and matching source access. Flag assets lacking redistribution rights before export. Keep private records, signed URLs, tracking identifiers and server keys out of the archive.

Bundle a plain-language inventory distinguishing studio content from covered templates and scripts. Follow the [source access and export rules](../HOSTED_AND_OPEN_SOURCE.md#source-access-and-exported-sites).

Separate the public data endpoint from the trusted booking origin. Validate both when changing deployment. For external booking use the approved link only. Explain that an exported copy requires its own update or removal and cannot be recalled by unpublishing the original.

**Gate.** Unpack on an unrelated static host, edit and rebuild from the supplied materials, inspect source access and scan for private data. Test disconnected reading, backend outage, a different backend and separate-host booking. Confirm expired offers cannot keep claiming availability and document the host’s removal or rebuild step.

### P3 · Verify and operate domains

Normalize hostnames and reject reserved names, ambiguous mappings and untrusted forwarded hosts. Require a fresh tenant-bound DNS challenge, uniqueness check and valid certificate before enabling an exact host. Scope routing, caches, redirects and canonical URLs by verified tenant and hostname. Keep authentication cookies on the trusted application. Monitor renewal and ownership, reverify transfers and remove obsolete mappings and certificates on detach.

**Gate.** Use controlled test domains for wrong proofs, duplicate claims, delayed DNS, failed TLS, renewal failure, ownership loss and reassignment. Unknown hosts must fail closed. Rehearse returning to the shared address without exposing another studio or leaving stale cached pages.

### P4 · Optional drafting and measured improvements

Allow owners to request draft text or a theme from approved public facts. Show the supporting facts and changes for review. Apply the same schemas and sanitizers as manual edits. Reject arbitrary scripts, executable model output, unsupported claims and unapproved media. No automatic publication or access to member records. Manual editing must work with no model configured.

**Gate.** Test fabricated details, malicious imported text, provider failure and refusal of analytics consent. Check search indexing against the canonical sitemap. Where authorized, report page views, booking handoffs and server-verified outcomes separately, with date range and coverage. Exclude personal details from URLs and reports. Do not infer a sale from a click or claim that a page caused a conversion.
