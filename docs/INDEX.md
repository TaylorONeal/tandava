# Tandava Documentation

Welcome to the Tandava documentation. This guide covers everything you need to set up, run, and grow your studio using Tandava.

---

## Start Here

| You are... | Start with |
|------------|------------|
| **Developer (first time)** | [QUICKSTART.md](../QUICKSTART.md) → [developer/README.md](developer/README.md) |
| **Contributor** | [CONTRIBUTING.md](../CONTRIBUTING.md) → [developer/01-domain-model.md](developer/01-domain-model.md) |
| **Studio owner** | [guides/TRAINING_PATH.md](guides/TRAINING_PATH.md) → [guides/BRANDING_GUIDE.md](guides/BRANDING_GUIDE.md) |
| **Designer** | [design/README.md](design/README.md) → [design/03-figma-structure.md](design/03-figma-structure.md) |
| **Mobile developer** | [app-store/STORE-APPS.md](app-store/STORE-APPS.md) (two apps, deep links) → [architecture/MOBILE_ARCHITECTURE.md](architecture/MOBILE_ARCHITECTURE.md) |
| **Understanding the system** | [architecture/DOMAIN_MODEL.md](architecture/DOMAIN_MODEL.md) |

---

## Quick Links

- [Release acceptance](testing/RELEASE-RISK-PLAN.md) — Candidate-specific checks for Member and Studio, including physical purchases, native returns and live Studio/import recovery
- [Member and Studio regression checks](testing/RELEASE-RISK-PLAN.md#synthetic-regression-checks-for-member-and-studio)
- [Reviewer walkthrough](app-store/REVIEWER-WALKTHROUGH.md) — Real-account journeys and review setup
- [Data API permissions](security/data-api-permissions.md) — Restricted access rollout, staff email boundaries and verification
- [Cancellation refund access](security/data-api-permissions.md#cancellation-refund-access)
- [Billing portal ownership and recovery](developer/stripe-setup.md#customer-portal)
- [Account deletion](operations/ACCOUNT-DELETION.md) — Approved 30-day direction, fulfillment procedure and remaining retention/processor gates

- **Growth specs (Oct 2026):** [PRD-020 Express Booking](prd/PRD-020-express-booking.md) · [PRD-021 Privates](prd/PRD-021-privates-and-appointments.md) · [PRD-022 Home studio, time zones, calendar](prd/PRD-022-home-studio-time-zones-calendar.md) · [PRD-023 Studio Network](prd/PRD-023-studio-network.md) · [PRD-024 Attribution everywhere](prd/PRD-024-attribution-everywhere.md) · [PRD-025 Off-site privates and private events](prd/PRD-025-offsite-privates-and-private-events.md) · [PRD-026 Booking links and widget install](prd/PRD-026-booking-links-and-widget-install.md) · [PRD-027 CRM marketing, measured ads, switching](prd/PRD-027-crm-marketing-ads-and-migration.md) · [PRD-028 Studio Directory](prd/PRD-028-studio-directory.md) · [Store apps](app-store/STORE-APPS.md) · [Help and FAQ rule](HELP-AND-FAQ.md)

- [Studio Directory](directory/README.md) — Public `/studios` directory (live, not indexed yet): where the data lives and who copies it, shared core with the TeacherTree teacher directory, booking-platform taxonomy and detection, scraping plan, task board with owner gates

- [Implementation Handoff](IMPLEMENTATION_HANDOFF.md) — Bug fixes, tested hosted foundations, remaining blockers and three product decisions

- [Hosted and open source](HOSTED_AND_OPEN_SOURCE.md) — canonical: what the hosted service adds, beta price, and which screens are live versus demo
- [Hosted Product Review](HOSTED_PRODUCT_REVIEW.md) — September 2026 completeness audit, competitor comparison, demo fixes, hosted onboarding/pricing proposal, costs and phased app strategy
- [Studio Sprout](developer/studio-sprout.md) — Blog-only studio-economics game, domain-scoped Vercel publication, build boundary, currency-preserving prerender, and verification

- [README](../README.md) — Project overview, architecture, and getting started
- [STATUS](STATUS.md) — Where to find current project status
- [ROADMAP](ROADMAP.md) — Development phases and feature status
- [Launch PRD](plans/PRD-launch-v1.md), [Backlog](plans/BACKLOG.md), [Progress](plans/PROGRESS.md) — Launch v1 plan, ordered tasks, state
- [Launch architecture diagrams](developer/07-launch-architecture.md) — Booking, payments, RLS model
- [FEATURE_INDEX](FEATURE_INDEX.md) — Complete feature status reference
- [DEMO_MODE](DEMO_MODE.md) — Demo mode setup and customization
- [NEXT_STEPS](NEXT_STEPS.md) — Prioritized task list for development
- [Competitive Analysis](competitive/README.md) — Competitor briefs, index, and the shared brief structure
- [Website Embed & Booking Links](guides/website-embed.md) — Share a link, or put the widget on your site
- [Positioning by Audience](positioning/AUDIENCES.md) — Which message belongs to which product and audience
- [Pricing Models](roadmap/PRICING_MODELS.md) — Flat vs per-location vs seat models for Tandava Cloud
- [General FAQ](FAQ.md) — Common questions answered quickly
- [Detailed FAQ](FAQ-detailed.md) — In-depth answers for complex scenarios

---

## Hosting & Distribution

| Document | Purpose |
|----------|---------|
| [Deployment Guide](../DEPLOYMENT.md) | Self-host Tandava for a single studio |
| [Operator Setup](OPERATOR_SETUP.md) | Run the hosted service (`tandavastudio.com`) many studios sign up for |
| [Deploy Agent Prompt](agent-prompts/deploy-hosted.md) | Paste-ready prompt to stand up the hosted service against your cloud accounts |
| [Device Installation](guides/DEVICE_INSTALLATION.md) | Installing Tandava as a PWA on Chromebook / Mac / iPad (no native installers) |
| [Multi-Tenancy & Host-Based Routing](architecture/MULTI_TENANCY.md) | How one deployment serves many studios; subdomain & custom-domain roadmap |

---

## Studio Guides

| Guide | Purpose |
|-------|---------|
| [Training Path](guides/TRAINING_PATH.md) | Onboarding → Branding → Growth learning sequence |
| [Branding Guide](guides/BRANDING_GUIDE.md) | How to customize your studio's brand |
| [Compensation Guide](guides/COMPENSATION_GUIDE.md) | Teacher payment models and setup |
| [Supabase Setup](guides/SUPABASE_SETUP.md) | Database, auth keys, and email templates |

---

## Architecture & Technical Docs

| Document | Purpose |
|----------|---------|
| [Domain Model](architecture/DOMAIN_MODEL.md) | Core concepts and entity relationships |
| [Mobile Architecture](architecture/MOBILE_ARCHITECTURE.md) | iOS/Android app technical design |
| [App Store Compliance](architecture/APP_STORE_COMPLIANCE.md) | Store submission requirements |
| [Design System](design/README.md) | Design tokens, Figma structure, components |
| [Cross-Platform Design](design/06-cross-platform.md) | Token exports for Web/iOS/Android |

---

## Workflow Guides

Step-by-step documentation for every key studio operation. Start with onboarding, then explore the workflows relevant to your day-to-day.

### Setup & Onboarding

| Guide | Description |
|-------|-------------|
| [Onboarding a New Studio](workflows/onboarding-new-studio.md) | Complete setup from account creation to going live |
| [Adding a Location](workflows/adding-a-location.md) | Expanding to a new physical space |
| [Data Import & Migration](workflows/data-import-and-migration.md) | Bringing your data from another system |

### People

| Guide | Description |
|-------|-------------|
| [Onboarding a Teacher](workflows/onboarding-a-teacher.md) | Adding teachers, setting pay, configuring availability |
| [Onboarding a Member](workflows/onboarding-a-member.md) | New student registration, waivers, first booking |
| [First-Time Guest Experience](workflows/first-time-guest.md) | Walk-ins, trial classes, and guest-to-member conversion |

### Daily Operations

| Guide | Description |
|-------|-------------|
| [Managing the Daily Schedule](workflows/managing-the-daily-schedule.md) | Class overrides, sub requests, attendance, cancellations |
| [Passes & Memberships](workflows/passes-and-memberships.md) | Setting up drop-ins, class packs, and recurring memberships |
| [Pausing a Membership](workflows/pausing-a-membership.md) | Configuring and managing membership freezes |
| [Guest Passes](workflows/guest-passes.md) | Buying and redeeming classes for someone else |

### Revenue & Growth

| Guide | Description |
|-------|-------------|
| [Promos & Discounts](workflows/promos-and-discounts.md) | Promo codes, intro offers, gift cards, and referral rewards |
| [Referral Programs](workflows/referral-programs.md) | Setting up word-of-mouth growth with tracked referrals |
| [Workshops & Events](workflows/workshops-and-events.md) | Creating workshops, trainings, retreats, and series |
| [Landing Pages & SEO](workflows/landing-pages-and-seo.md) | Building SEO-optimized pages with conversion tracking |

---

## Recommended Reading Order

If you're setting up Tandava for the first time, we recommend reading the guides in this order:

1. **[Onboarding a New Studio](workflows/onboarding-new-studio.md)** — Get your studio configured
2. **[Onboarding a Teacher](workflows/onboarding-a-teacher.md)** — Add your teaching team
3. **[Passes & Memberships](workflows/passes-and-memberships.md)** — Set up your pricing
4. **[Managing the Daily Schedule](workflows/managing-the-daily-schedule.md)** — Understand daily operations
5. **[Onboarding a Member](workflows/onboarding-a-member.md)** — Learn the student experience
6. **[Data Import & Migration](workflows/data-import-and-migration.md)** — Bring in existing data (if applicable)

After that, explore the growth-focused guides as your studio settles in:

7. **[Promos & Discounts](workflows/promos-and-discounts.md)** — Drive initial signups
8. **[Referral Programs](workflows/referral-programs.md)** — Activate word-of-mouth
9. **[Workshops & Events](workflows/workshops-and-events.md)** — Expand your offerings
10. **[Landing Pages & SEO](workflows/landing-pages-and-seo.md)** — Grow your online presence

---

## App Navigation Reference

Quick reference for where to find things in the Studio Management dashboard:

| Sidebar Item | Path | What's There |
|-------------|------|-------------|
| Dashboard | `/manage` | Today's overview, metrics, alerts |
| Schedule | `/manage/schedule` | Weekly view, sub requests, cancellations |
| Events | `/manage/events` | Workshops, trainings, retreats, series |
| Students | `/manage/students` | Student list, profiles, memberships |
| Teachers | `/manage/teachers` | Teacher profiles, pay rates, availability |
| Offerings | `/manage/offerings` | Class types, descriptions, capacity |
| Promo Codes | `/manage/promo-codes` | Discount codes, usage tracking |
| Financials | `/manage/financials` | Membership types, class packs, transactions |
| Landing Pages | `/manage/landing-pages` | SEO pages, conversion tracking |
| Reports | `/manage/reports` | Attendance, revenue, teacher performance |
| Import Data | `/manage/import` | CSV import with column mapping |
| Settings | `/manage/settings` | Studio info, policies, branding, integrations |

Additional pages (not in sidebar):
- **Onboarding Wizard** — `/manage/onboarding` — Guided first-time setup
- **Member Detail** — `/manage/members/:id` — Individual student profile and history

---

*Need help with something not covered here? Open an issue on GitHub and we'll add documentation for it.*
