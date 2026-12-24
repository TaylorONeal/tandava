/**
 * Copy for the hosted studio-owner pages: the home page (/ and /for-studios)
 * and the search landing pages. One source for three readers:
 *   - the React pages (src/pages/ForStudios.tsx, src/pages/marketing/LandingPage.tsx)
 *   - the static HTML that scripts/prerender-pages.ts writes for crawlers
 *   - llms.txt, written by the same script
 *
 * Rules (docs/plans/AUDIENCES_AND_COPY.md):
 *   - Every claim is true of the hosted product today. The app is "coming
 *     soon" until STUDIO_APP_LIVE flips, and the copy reads that flag.
 *   - Price: BETA_PRICE below (decision D1, Nov 27, 2026). Always say it is
 *     beta pricing and that studios contact us to start.
 *   - Open source is a trust line below the fold here; /open-source owns it.
 *   - Plain words. No hype, no dashes as punctuation.
 */
import { STUDIO_APP, STUDIO_APP_LIVE, studioAppAvailability } from "../../config/studioApp";
import { SUPPORT_EMAIL } from "./schema";

/**
 * Hosted beta price (decision D1, Nov 27, 2026): about half the average entry
 * price of Mindbody, Arketa and Momence. Sources and math:
 * docs/plans/PRICING-BETA.md. Change the number there and here together.
 * Terms (month to month, 12-month price hold) are a DRAFT pending the
 * maintainer's decision; see PRICING-BETA.md "Beta terms".
 */
export const BETA_PRICE = {
  monthlyUsd: 29,
  line: "Beta pricing: $29 a month per location, with no cut of your payments. Stripe's card fees are the only other cost.",
  contact: `Month to month, with no fee to leave. Beta studios keep this price for 12 months from their start date. Write to ${SUPPORT_EMAIL} to start.`,
} as const;

export interface MarketingSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  /** Ordered steps, rendered as a numbered list. */
  steps?: { title: string; body: string }[];
  /** Source or follow-up links, rendered as a list under the section. */
  links?: MarketingLink[];
}

export interface MarketingLink {
  /** A site path ("/blog/...") or a full https URL for an outside source. */
  href: string;
  label: string;
}

export interface MarketingFaq {
  q: string;
  a: string;
}

export interface MarketingPage {
  route: string;
  /** <title> before " | Tandava". Aim for under 60 characters in total. */
  title: string;
  /** Meta description. Aim for 120 to 158 characters. */
  description: string;
  eyebrow: string;
  h1: string;
  intro: string[];
  sections: MarketingSection[];
  faq: MarketingFaq[];
  /** Internal links at the foot of the page. */
  related: { to: string; label: string }[];
  ogImage: string;
  /** True for the page about the iPhone app itself. */
  isAppPage?: boolean;
  /** Last fact check (YYYY-MM-DD), for pages that quote other vendors' prices. */
  updated?: string;
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** The app in a sentence: both platforms once the App Store switch is on. */
const ourApp = (live: boolean) => (live ? "our app for iPhone and Android" : "our iPhone app");

/** "coming soon to the App Store" or "on the App Store and Google Play". */
export function appStatusPhrase(live: boolean = STUDIO_APP_LIVE): string {
  return lower(studioAppAvailability(live));
}

/** What the staff app does. Only what Tandava Studio 1.0 does (PR 113 scope). */
export const STUDIO_APP_FEATURES = [
  "Scan a member's check-in pass with the camera. A green card and a short buzz confirm it.",
  "Check people in from the class roster when they don't have their pass.",
  "See today's classes, and the next two weeks of what you teach.",
  "Move a weekly class or change a price without opening a laptop.",
  "Share your booking link from your phone's share menu.",
];

/** What owners run on the web. Each line is live on the hosted product. */
export const WEB_FEATURES = [
  "Weekly class schedule, teachers and staff",
  "Drop-ins, class packs and memberships, paid by card through Stripe",
  "Online booking, waitlists, and class cancellations with refunds",
  "A booking page you can share, and a schedule you can embed on your own site",
  "Check-in from the class roster",
  "Member import from a spreadsheet (CSV)",
  "Follow-up emails for new students, and where your bookings come from",
];

/**
 * On the roadmap, not live yet. Shown as "coming", never as a feature.
 * Matches the demo-only list in docs/HOSTED_AND_OPEN_SOURCE.md.
 */
export const COMING_WEB_FEATURES = ["member profiles", "revenue reports", "workshops and events", "a front desk kiosk screen"];
export const COMING_LINE = `Coming next: ${COMING_WEB_FEATURES.join(", ")}.`;

/**
 * Owner questions on the home page (src/content/help.ts ids, in order). Only things that work today: planned
 * features stay on /help, where they are labelled, so a first visit isn't a
 * roadmap.
 */
export const HOME_FAQ_IDS = [
  "where-to-sign-up",
  "need-to-host",
  "express-booking",
  "explore-on-studio-page",
  "class-time-zone",
  "tracking-privacy",
];

// ---------------------------------------------------------------------------
// Home (/ and /for-studios)
// ---------------------------------------------------------------------------

export function homeContent(live: boolean = STUDIO_APP_LIVE) {
  return {
    route: "/",
    title: "Studio software for yoga and pilates studios",
    description: live
      ? "Set up your yoga, pilates or barre studio on the web: schedule, packs, memberships and booking. Staff check members in with the Tandava Studio app."
      : "Set up your yoga, pilates or barre studio on the web: schedule, packs, memberships and booking. A staff check-in app for iPhone is coming soon.",
    eyebrow: "For yoga, pilates and movement studios",
    h1: "Set up your studio on the web. Check people in from your phone.",
    intro: `Tandava runs your class schedule, class packs, memberships and online booking. You set it up here, in your browser. Your front desk and teachers check members in at the door with ${STUDIO_APP.name}, ${ourApp(live)}, ${appStatusPhrase(live)}.`,
    finePrint: `No card needed to set up. ${BETA_PRICE.line} ${BETA_PRICE.contact}`,
    steps: [
      {
        title: "Create your studio on the web",
        body: "Sign up with your email, then add your name, location, teachers and class types. The setup wizard saves as you go, so you can stop and pick it up later.",
      },
      {
        title: "Publish your schedule",
        body: "You get a booking page to share and a schedule to embed on your own website. Students pay by card when they book. You add your bank details once, in a short form run by our payments partner Stripe.",
      },
      {
        title: "Invite your staff",
        body: `Add your teachers and front desk by email during setup. They sign in to ${STUDIO_APP.name} with that email and check people in at the door.`,
      },
    ],
    webCard: {
      heading: "On the web, for owners",
      body: "Everything about running the studio lives here. This is also where a studio is created: the app has no sign-up.",
    },
    appCard: {
      heading: `In the app, for the door`,
      body: `${STUDIO_APP.name}${live ? " for iPhone and Android" : " for iPhone"} is for owners, front desk staff and teachers. Staff sign in with the account their studio invited.`,
    },
    pilot: {
      heading: "We are starting with a few studios",
      body: `Tandava is new. We are onboarding our first studios in Austin and working with each owner directly, so when something is rough you talk to the person who can fix it. ${BETA_PRICE.line} ${BETA_PRICE.contact}`,
    },
    openSource: {
      heading: "Open source, if you ever want it",
      body: "Tandava's code is public under the AGPL-3.0 license. You don't need to care about that to use it: the hosted version is the same code, run for you. It does mean you can read exactly how your data is stored. If you have a developer and would rather run your own copy, start here.",
      linkLabel: "Self-hosting and the code",
    },
    guides: [
      { to: "/studio-app", label: `${STUDIO_APP.name}, the check-in app` },
      { to: "/yoga-studio-software", label: "Yoga studio software for small studios" },
      { to: "/class-booking-software", label: "Online class booking" },
      { to: "/tools/studio-calculator", label: "Free studio profitability calculator" },
    ],
  };
}

// ---------------------------------------------------------------------------
// Search landing pages
// ---------------------------------------------------------------------------

export function landingPages(live: boolean = STUDIO_APP_LIVE): MarketingPage[] {
  const status = appStatusPhrase(live);
  return [
    {
      route: "/studio-app",
      isAppPage: true,
      title: "Tandava Studio: check-in app for yoga studios",
      description: live
        ? "Scan members in at the door with your phone's camera, check in from the roster and run today's classes. Free for studios on Tandava."
        : "Scan members in at the door with your iPhone camera, check in from the roster and run today's classes. Coming soon to the App Store.",
      eyebrow: `${STUDIO_APP.name} for ${live ? STUDIO_APP.platform : "iPhone"}`,
      h1: "Check members in at the door with your phone.",
      intro: [
        `${STUDIO_APP.name} is the staff app for studios that run on Tandava. Point the camera at a member's check-in pass and they're in. No pass? Tap their name on the roster.`,
        live ? `It's free, and it's ${status}.` : `It's free, it's for iPhone, and it's ${status}.`,
      ],
      sections: [
        { heading: "What it does", bullets: STUDIO_APP_FEATURES },
        {
          heading: "How your team gets it",
          steps: [
            { title: "Set up your studio on the web", body: "Studios are created at tandavastudio.com, not in the app." },
            { title: "Invite your staff by email", body: "Teachers and front desk staff get an email invitation to join your studio." },
            { title: "They install the app and sign in", body: "Same email, same password. Owners use it too." },
          ],
        },
        {
          heading: "Where members get their pass",
          paragraphs: [
            `${live ? "Members" : "When the app launches, members"} open My Schedule on the web and tap Check-in pass for the class they booked. Check-in opens 60 minutes before class starts. Scanning the same pass twice changes nothing, so a double scan at a busy door is harmless.`,
          ],
        },
        {
          heading: "Your camera, your phone",
          paragraphs: [
            "The camera is used only to read the pass, on the phone. No photos or video are stored or sent. The app shows a banner when you're offline, because a check-in needs a connection to save.",
          ],
        },
      ],
      faq: [
        {
          q: "Can I create my studio in the app?",
          a: "No. You create your studio on the web, then invite your staff by email. The app is for signing in and running the door.",
        },
        {
          q: "Is there an Android version?",
          a: `Yes. ${STUDIO_APP.name} is on Google Play${live ? " and the App Store" : `, and the iPhone version is ${status}`}. On any other device, staff can check people in from the class roster in a web browser.`,
        },
        {
          q: "Do members need the app?",
          a: live
            ? "No. Members book and get their check-in pass on the web, in their phone's browser. The app is for staff."
            : "No. Members book on the web, in their phone's browser, and that's where their check-in pass will be when the app launches. The app is for staff.",
        },
        {
          q: "What does it cost?",
          a: "The app is free. It works with your studio's Tandava account.",
        },
      ],
      related: [
        { to: "/", label: "Set up your studio on the web" },
        { to: "/yoga-studio-software", label: "Yoga studio software for small studios" },
        { to: "/class-booking-software", label: "Online class booking" },
      ],
      ogImage: "/og-studio-app.png",
    },
    {
      route: "/yoga-studio-software",
      title: "Yoga studio software for small, independent studios",
      description:
        "Schedule, class packs, memberships, online booking and check-in for small yoga studios. Set it up on the web; staff check people in from an app on their phone.",
      eyebrow: "Yoga studio software",
      h1: "Yoga studio software for small, independent studios",
      intro: [
        "Tandava is made for a studio with one or two rooms, a few teachers and an owner who also teaches the early class. It covers the daily work of running classes and leaves out the rest.",
      ],
      sections: [
        { heading: "What it covers", bullets: WEB_FEATURES },
        { heading: "On the roadmap", paragraphs: [COMING_LINE] },
        {
          heading: "Built around classes",
          paragraphs: [
            "A class has a room, a teacher, a capacity and a waitlist. Tandava models those directly, so a drop-in, a class pack and a membership all book into the same class the same way, and your attendance numbers mean the same thing everywhere.",
          ],
        },
        {
          heading: "Run the door from your phone",
          paragraphs: [
            `${STUDIO_APP.name}, our app for owners, front desk and teachers, scans members' check-in passes and checks people in from the roster. It is ${status}. ${live ? "On any other device" : "Until then"}, check-in works from the roster in a browser.`,
          ],
        },
        {
          heading: "What it costs",
          paragraphs: [
            `${BETA_PRICE.line} ${BETA_PRICE.contact}`,
            "The code is open source under AGPL-3.0, so a studio with a developer can also run its own copy and pay only for hosting.",
          ],
        },
      ],
      faq: [
        {
          q: "Does it work for pilates and barre studios too?",
          a: "Yes, for anything that runs as scheduled classes with a teacher and a capacity: yoga, mat pilates, barre, meditation, dance.",
        },
        {
          q: "Do my students need to download an app?",
          a: "No. They book on your booking page in their phone's browser. When you turn on instant booking, a first-time visitor can book a drop-in with just a name and email.",
        },
        {
          q: "Can I keep my own website?",
          a: "Yes. Embed your Tandava schedule on it, or link to your booking page.",
        },
        {
          q: "Who builds it?",
          a: "Purafield Studio, a small company in Austin, Texas. Write to hello@purafieldstudio.com and a person answers.",
        },
      ],
      related: [
        { to: "/", label: "Set up your studio" },
        { to: "/studio-app", label: `${STUDIO_APP.name}, the check-in app` },
        { to: "/class-booking-software", label: "Online class booking" },
        { to: "/tools/studio-calculator", label: "Free studio profitability calculator" },
        { to: "/open-source", label: "Open source studio software" },
      ],
      ogImage: "/og-image.png",
    },
    {
      route: "/class-booking-software",
      title: "Class booking software for small studios",
      description:
        "A booking page students can use on a phone, waitlists, class packs and memberships, and a schedule to embed on your site. For yoga, pilates and barre studios.",
      eyebrow: "Online class booking",
      h1: "Online class booking for small studios",
      intro: [
        "Students want to pick a class and pay in under a minute, on their phone. Tandava gives your studio a booking page that does that, and a schedule you can put on your own website.",
      ],
      sections: [
        {
          heading: "What students see",
          bullets: [
            "Your schedule, with times in your studio's time zone",
            "Book a class and pay by card on the next screen",
            "Instant booking for first-time visitors: name and email, no account, when you turn it on",
            "A waitlist when a class is full",
            "Add the class to their calendar",
          ],
        },
        {
          heading: "What you set",
          bullets: [
            "Drop-in prices, class packs and memberships",
            "Capacity for each class",
            "Whether your booking page is live",
            "Whether your classes are listed on Tandava Discover, where students search for a class",
          ],
        },
        {
          heading: "On your own website",
          paragraphs: [
            "Copy one embed code from your settings and your live schedule appears on your site, on any site builder that lets you paste custom code. Or just link to your booking page.",
          ],
        },
        {
          heading: "At the door",
          paragraphs: [
            live
              ? `Every booking comes with a check-in pass. Your staff scan it with ${STUDIO_APP.name}, ${ourApp(live)}, or check people in from the roster.`
              : `Today your staff check people in from the class roster. With ${STUDIO_APP.name}, our iPhone app ${status}, each booking also gets a check-in pass they scan at the door.`,
          ],
        },
      ],
      faq: [
        {
          q: "Do students need an account to book?",
          a: "Not for a single drop-in when instant booking is on. Class packs and memberships need an account, because they bill again later.",
        },
        {
          q: "How do I get paid?",
          a: "Students pay by card through Stripe. You add your bank details once and payouts go to your account. While we onboard our first studios, we switch payments on with you once you start on beta pricing.",
        },
        {
          q: "Which time zone do students see?",
          a: "The studio's, named in words. If a student's phone is in another zone, they also see their local time.",
        },
      ],
      related: [
        { to: "/", label: "Set up your studio" },
        { to: "/yoga-studio-software", label: "Yoga studio software for small studios" },
        { to: "/studio-app", label: `${STUDIO_APP.name}, the check-in app` },
      ],
      ogImage: "/og-image.png",
    },
    mindbodyAlternativesPage(),
  ];
}

export const LANDING_ROUTES = ["/studio-app", "/yoga-studio-software", "/class-booking-software"] as const;

/**
 * Decision pages: landing pages that compare Tandava with named vendors. They
 * are the only marketing pages allowed to print another vendor's price, and
 * only with the date it was read and a link to that vendor's own pricing page.
 */
export const DECISION_ROUTES = ["/mindbody-alternatives"] as const;

// ---------------------------------------------------------------------------
// Decision pages (see DECISION_ROUTES)
// ---------------------------------------------------------------------------

/**
 * Date every competitor price on the decision pages was read, each from the
 * vendor's own pricing page. Re-read them all before changing this date.
 */
export const COMPETITOR_PRICES_CHECKED = { iso: "2026-12-18", label: "December 18, 2026" } as const;

const asOf = `as of ${COMPETITOR_PRICES_CHECKED.label}`;

/**
 * /mindbody-alternatives. Facts: competitor prices from each vendor's own
 * pricing page (links below); benchmark from
 * src/content/blog/studio-software-market-benchmark-2026.md; switching scope
 * from src/content/help.ts id "switching". Beta terms come from
 * BETA_PRICE.contact (draft pending the maintainer's decision).
 */
function mindbodyAlternativesPage(): MarketingPage {
  return {
    route: "/mindbody-alternatives",
    title: "Mindbody alternatives for small yoga studios",
    description:
      "Leaving Mindbody? Compare staying, moving to Arketa, Walla or Momence, or Tandava at $29 a month per location. Prices checked December 18, 2026.",
    eyebrow: "Switching from Mindbody",
    h1: "Mindbody alternatives for small yoga studios",
    intro: [
      `Small yoga studios leaving Mindbody usually want a lower monthly bill, no added cut of card payments, and their client list in hand. As of ${COMPETITOR_PRICES_CHECKED.label}, Mindbody's entry plan starts at $79 a month per location, and Mindbody Payments adds $0.10 to $0.30 per transaction on top of its card rate. Tandava's hosted beta is $29 a month per location, takes no cut, and imports a Mindbody client list from a CSV export today.`,
    ],
    sections: [
      {
        heading: "Your options, and who each one fits",
        bullets: [
          "Stay on Mindbody if new clients find you through the Mindbody app. Its consumer marketplace sends you people who have never heard of your studio, and Tandava has nothing like it yet.",
          "Move to an established platform such as Arketa, Walla, Momence or Mariana Tek if you want a mature product with a longer feature list. These are where the studios in our benchmark went when they left Mindbody.",
          "Pick a lower-cost tool with a published monthly price, such as Punchpass, if price matters most and you want to see it before any sales call.",
          "Try Tandava if you run one or two rooms and need a class schedule, packs, memberships, online booking, card payments and check-in, at $29 a month per location with no cut of your payments.",
        ],
      },
      {
        heading: `What each option costs, ${asOf}`,
        paragraphs: [
          "Each figure below was read from the vendor's own pricing page. Prices change, so check the linked page before you decide. Where a vendor does not publish a number, we say so rather than repeat one from a review site.",
        ],
        bullets: [
          "Mindbody: Starter from $79 a month per location. Accelerate and Ultimate are priced on a sales call. Mindbody Payments adds $0.10 to $0.30 per transaction on top of a rate the page does not list. A new client's first purchase through the Mindbody app costs 20%, capped at $30. Moving your data out: the page says fees may apply.",
          "Arketa: Lite is $59 a month, with card fees from 5.9% plus 30 cents. Core and The Bundle are priced in a demo, with card fees from 2.9% plus 30 cents.",
          "Walla: Core from $299 a month per location, with a one-year minimum contract. Pro is from $499 and Scale from $749.",
          "Momence: no public price. Its pricing page asks you to request a custom package.",
          "Punchpass: plans from $59 a month, month to month, with no add-on processing fee.",
          "Tandava: $29 a month per location during the beta, month to month. No platform cut. Card payments run through your own Stripe account, so Stripe's own fee is the only other cost. For reference, Stripe's standard US online card rate is 2.9% plus 30 cents.",
        ],
        links: [
          { href: "https://www.mindbodyonline.com/business/pricing", label: "Mindbody pricing" },
          { href: "https://www.arketa.com/pricing", label: "Arketa pricing" },
          { href: "https://www.hellowalla.com/us/pricing", label: "Walla pricing" },
          { href: "https://momence.com/pricing", label: "Momence pricing" },
          { href: "https://punchpass.com/llms.txt", label: "Punchpass plans" },
          { href: "https://stripe.com/pricing", label: "Stripe pricing" },
        ],
      },
      {
        heading: "Where studios that left Mindbody went",
        paragraphs: [
          "In June 2026 we checked the live booking link of 301 independent studios. We found 12 documented platform switches. Nine left Mindbody and three left WellnessLiving. None moved toward Mindbody, and none moved to Tandava.",
          "The 12 landed on Arketa (4), Mariana Tek (4), Walla (3) and Momence (1). Twelve is a floor, not a rate: it only counts switches that left a public trail.",
        ],
        links: [{ href: "/blog/studio-software-market-benchmark-2026", label: "The 301-studio benchmark, with every switch listed" }],
      },
      {
        heading: "What moves across to Tandava today",
        paragraphs: [
          "Your client list. Export it from Mindbody as a CSV file and import it into Tandava. The same import reads exports from Momence, Walla, Arketa, WellnessLiving or any spreadsheet.",
          "Not yet: attendance and transaction history, class pack balances, active memberships with their renewal dates, marketing opt-ins, and cards on file. Those are planned, not live. Until they are, plan how to carry over members who still have a pack balance or an active membership.",
          "Your old provider may charge for an export or need notice to release cards on file. Ask Mindbody before you set a switch date.",
        ],
      },
      {
        heading: "What Mindbody does that Tandava does not",
        paragraphs: [
          "Mindbody's consumer app puts your classes in front of people looking for a class nearby. For a studio that fills classes that way, the 20% first-purchase fee, capped at $30, can be worth paying. Tandava has no marketplace like that live today.",
        ],
      },
      {
        heading: "What Tandava covers today",
        paragraphs: ["Each of these works on the hosted product now:"],
        bullets: WEB_FEATURES,
      },
      {
        heading: "What is still to come",
        paragraphs: [
          "Tandava is new. We are onboarding our first studios in Austin and working with each owner directly.",
          COMING_LINE,
        ],
      },
      {
        heading: "Try it before you decide",
        paragraphs: [
          `Look around a demo studio first. When you are ready, set up your studio on the web. ${BETA_PRICE.line} ${BETA_PRICE.contact}`,
        ],
        links: [
          { href: "/demo", label: "Look around a demo studio" },
          { href: "/yoga-studio-software", label: "Yoga studio software for small studios" },
        ],
      },
    ],
    faq: [],
    related: [
      { to: "/blog/studio-software-pricing-and-what-the-cut-buys", label: "What studio software costs, and what the cut buys" },
      { to: "/blog/how-to-choose-studio-software", label: "How to choose studio software" },
      { to: "/blog/discovery-platforms-vs-your-own-funnel", label: "Discovery platforms vs your own funnel" },
      { to: "/class-booking-software", label: "Online class booking" },
    ],
    ogImage: "/og-image.png",
    updated: COMPETITOR_PRICES_CHECKED.iso,
  };
}

export function landingPageFor(route: string, live: boolean = STUDIO_APP_LIVE): MarketingPage | undefined {
  return landingPages(live).find((p) => p.route === route);
}
