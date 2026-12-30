# Hosted Tandava and open-source Tandava

This is the canonical page for how the hosted service relates to the open-source code. README, `/open-source`, the hosted marketing copy and agent docs point here. If they disagree with this file, this file wins and the others get fixed.

Think WordPress: wordpress.org is the software, wordpress.com is one company running it for you. Tandava works the same way.

| | Open source (this repo) | Hosted (tandavastudio.com) |
|---|---|---|
| What it is | The full application: web app, database migrations, edge functions, native app shells | One operator, Purafield Studio LLC, running that code for studios |
| Code | AGPL-3.0, everything in this repo | Built from `main` of this repo. No private fork, no paid-only features |
| Who runs it | You: Supabase, a static host, Stripe, email, backups, upgrades, support | Purafield Studio |
| Price | Free. You pay your own hosting and Stripe fees | Beta: $29 a month per location, no cut of payments |
| Studio network | Discover (`/discover`) lists the studios in your own database | Discover spans every studio on tandavastudio.com that turns it on |
| Studio directory | `/studios` ships with the same public data file (`src/data/directory/`) | Same page and data, kept current by the operator |
| Staff app | Build your own from `native/studio` under your own bundle ID and backend | Tandava Studio on the App Store and Google Play, pointed at the hosted backend |
| Member app | Same code, not shipped yet | Members book on the web. A store app comes later |
| Support | GitHub issues, best effort | hello@purafieldstudio.com, a person answers |

## What the hosted service adds, and what it does not

The hosted service adds operations, not features: a production database with row-level security checked by `npm run test:db`, a Stripe Connect platform account, email delivery, bot protection, store listings for the apps, and a person to write to.

It never adds code that self-hosters can't run. If the hosted product needs a feature, the feature lands in this repo. Operator-only material, such as production SQL handoffs in `scripts/db/prod/` and store build workflows in `codemagic.yaml`, is in the repo too. It's specific to the hosted deployment's accounts, but it doesn't change what the software does.

The name "Tandava Studio" and the store listings belong to the hosted service. A self-hosted copy of the staff app should ship under its own name and bundle ID (see the Android dev ID rule in [AGENTS.md](../AGENTS.md)). The App Store and Google Play badges in `public/badges` are Apple and Google artwork under their own terms, not the AGPL.

## Website Builder and hosting

The [Website Builder requirements](prd/PRD-029-website-builder.md) describe a proposal. Booking links and schedule embeds already have application routes. The landing-page editor is a demo. Managed custom domains, publishing, static export and assisted drafting are proposed capabilities.

The same AGPL-3.0 feature code must be available to hosted and self-hosted operators. A studio can choose its deployment. Managed hosting may charge for infrastructure, support, domain operations and optional AI usage. Self-hosters must be able to configure equivalent services or run without optional providers.

| Publish with the application | Keep private in operations |
| --- | --- |
| Editor, typed block schemas, themes, renderer, revision and publishing logic, exporter, widgets, public API contracts, migrations and required build, install and run scripts | Production credentials and configuration values, provider accounts, private keys, customer records, backups and unpublished studio material |
| Generic provider adapters, domain verification and provisioning logic that form part of the covered work, configuration examples and tests | Contracts, billing records, market research, support procedures and genuinely independent service operations |

A repository or service boundary does not remove required code from Corresponding Source. Keep the software usable without access to the hosted operator’s systems. Publish configuration instructions and placeholders while protecting actual operational values. Refer uncertain combined-work or third-party licensing questions to counsel before release.

### Source access and exported sites

The [repository license](../LICENSE) governs. These requirements apply to the proposed delivery paths.

- **Network use (§13).** When running a modified version that supports remote network interaction, prominently offer every remote user free access to the Corresponding Source for the exact version they use. Provide a visible source link to a downloadable, versioned archive, including on public pages and interactive embeds. Verify the link as a signed-out visitor. A moving branch can point to different code.
- **Source completeness (§1).** Include the preferred form for modification, required interface definitions, covered dependencies and scripts needed to generate, install, run and modify the work, subject to the license’s exclusions. Test a clean rebuild with documented substitute configuration.
- **Studio content (§2).** Output is covered only to the extent its contents constitute a covered work. Studios must own or have permission to use and redistribute their text, images and other assets. Keep those rights distinct from the code license. Source delivery must not expose personal information, private customer media or secrets. Use replaceable sample assets for rebuilds.
- **Distribution (§§4–6).** Inventory the covered JavaScript, templates and other code included in each export. Preserve copyright, license and modification notices and third-party terms. For covered non-source forms distributed by download, provide equivalent access to matching machine-readable Corresponding Source at no extra charge, with clear directions alongside the download. Include a source path and license materials in the ZIP. Maintain access for as long as required and supply Installation Information where §6 requires it. Verify that a recipient can locate, modify and rebuild the distributed version.

## What is live versus demo

The repo has more screens than the hosted product runs on real data. The hosted owner workspace only opens routes with a real data contract. The list is `liveStudioRoutes` in [`src/lib/hosted/studioRoutes.ts`](../src/lib/hosted/studioRoutes.ts):

- Dashboard, weekly schedule, classes and pricing, teachers and staff, settings, onboarding
- Member CSV import, share links, schedule embed, automations, booking source analytics
- Staff app: sign-in, teaching schedule and roster, one-tap check-in, scan to check in

On the dashboard, owners and admins can review up to five upcoming classes with reported waitlists or bookings that meet or exceed a known capacity. The 14-day view can be partial. Missing bookings can look like zero, so the dashboard does not estimate low attendance.

Everything else (CRM, financial reports, events, retail, campaigns and the rest) is **demo only**. It runs on sample data in demo mode (`VITE_DEMO_MODE=true` or `/demo`) and is not wired to the database. Treat it as a design for contributors to build out, not as a shipped feature. [FEATURE_INDEX.md](FEATURE_INDEX.md) labels each feature.

When a demo screen gets a real data contract, add its route to `liveStudioRoutes`, update this list and FEATURE_INDEX in the same PR.

## Writing rules for docs and copy

- Hosted pages claim only what is live (list above) and quote the price from `BETA_PRICE` in `src/content/marketing/pages.ts`.
- `/open-source` and README may describe demo screens, but must say they are demo.
- Never say "nothing is held back" about features without the live/demo caveat. The code is all here, but not all of it is production-ready.
