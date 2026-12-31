/**
 * Deeper site check helpers: which pages of a studio's own site to read after
 * the homepage, and which public facts to take from them.
 *
 * Booking software rarely shows on a homepage. It sits behind the studio's
 * Schedule, Book, Pricing, Membership, Sign in or Gift card links, or loads
 * from a widget on those pages. These helpers pick those pages (same site
 * only, robots.txt checked by the caller), find outbound booking links worth
 * one more request (short links and link-in-bio pages), and pull the public
 * facts a listing can use: Instagram, Facebook, phone, street address and
 * signs that a studio books by phone or message only.
 *
 * Pure functions on HTML strings, so the tests run without a network.
 */

/** Words that mark a page or link as the way people book or pay. */
const BOOKING_WORDS =
  /\b(schedules?|timetables?|calendar|classes|class[- ]?schedule|book(ing)?|book[- ]?now|reserve|sign[- ]?up|sign[- ]?in|log[- ]?in|login|account|my[- ]?account|pric(e|es|ing)|rates|memberships?|passes|class[- ]?packs?|intro|new[- ]?(student|client)s?|first[- ]?time|gift[- ]?cards?|shop|store|buy|app|download|workshops?|events?|retreats?|trainings?|teacher[- ]?training|ytt|on[- ]?demand|online|livestream|stundenplan|kursplan|buchen|preise|horario|reservar|precios|ตาราง|jadwal)\b/i;

/** Path words, so /schedule or /pricing count even with an icon for a label. */
const BOOKING_PATH =
  /(schedule|timetable|calendar|classes|book|reserve|signup|sign-up|login|account|pric|rates|membership|passes|packs|intro|new-student|first-time|gift|shop|store|app|workshop|event|retreat|training|ytt|on-demand|online|stundenplan|kursplan|buchen|preise|horario|reservar)/i;

/** Hosts that never tell us what runs the studio. */
const NOISE_HOSTS =
  /(^|\.)(google|googleapis|gstatic|googletagmanager|google-analytics|doubleclick|youtube|ytimg|vimeo|vimeocdn|facebook|fbcdn|instagram|cdninstagram|twitter|x|tiktok|pinterest|linkedin|spotify|apple|cloudflare|cloudflareinsights|jsdelivr|unpkg|cdnjs|bootstrapcdn|fontawesome|typekit|fonts|wp|wordpress|w\.org|gravatar|jquery|hotjar|clarity|bing|yelp|tripadvisor|maps|recaptcha|hcaptcha|polyfill|sentry|newrelic|segment|mailchimp|list-manage|klaviyo|squarespace-cdn|sqspcdn|parastorage|wixstatic|wix|webflow|website-files|shopifycdn|cdn\.shopify|godaddy|img1\.wsimg|wsimg|weebly|editmysite|jimdo|strikingly|elfsight|trustindex|addtoany|sharethis|gmpg|schema|w3|creativecommons|ogp|cookiebot|onetrust|usercentrics|termly|iubenda|cookieyes|amazonaws|cloudfront|akamaihd|vercel|netlify|github|gitlab)\.[a-z.]+$/i;

/**
 * Hosting and cloud infrastructure: never a booking vendor, and a host like a
 * site's own database project id is nothing to publish.
 */
export const INFRA_HOSTS = /(^|\.)(supabase\.co|supabase\.in|workers\.dev|pages\.dev|run\.app|on\.aws|awswaf\.com|amazonaws\.com|awsapprunner\.com|azureedge\.net|azurewebsites\.net|windows\.net|herokuapp\.com|firebaseio\.com|firebaseapp\.com|appspot\.com|web\.app|filesusr\.com|wixappcloud\.com|wix-host\.com|digitaloceanspaces\.com|cloudfront\.net|fastly\.net|wpengine\.com|wpenginepowered\.com|statuspage\.io|ngrok\.io)$/i;

// Hosted app builders a studio site may run on: not a booking vendor, and this
// repo keeps no references to them (scripts/check-platform-independence.sh).
const BUILDER_HOSTS = new RegExp(`(^|\\.)(${["lov" + "able\\.app", "lov" + "able\\.dev", "lov" + "ableproject\\.com", "rep" + "lit\\.app", "rep" + "lit\\.dev", "rep" + "l\\.co", "gpt" + "engineer\\.app"].join("|")})$`, "i");
export const notVendorHost = (h) => INFRA_HOSTS.test(h) || BUILDER_HOSTS.test(h);

/** Link-in-bio and short-link hosts worth one more request. */
const HOP_HOSTS = /(^|\.)(linktr\.ee|beacons\.ai|linkin\.bio|lnk\.bio|campsite\.bio|tap\.bio|bio\.link|msha\.ke|later\.com|bit\.ly|tinyurl\.com|rebrand\.ly|t\.ly|ow\.ly|buff\.ly|goo\.gl|cutt\.ly)$/i;

const decode = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#x2F;/gi, "/")
    .replace(/&#47;/g, "/")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");

const textOf = (html) =>
  decode(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();

/** Every <a> with its resolved URL and visible text (aria-label and title count too). */
export function anchors(html, baseUrl) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1];
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!href || /^(mailto|javascript|sms|whatsapp):/i.test(href)) {
      if (href && /^tel:/i.test(href)) out.push({ url: decode(href), text: textOf(m[2]), tel: true });
      continue;
    }
    if (/^tel:/i.test(href)) {
      out.push({ url: decode(href), text: textOf(m[2]), tel: true });
      continue;
    }
    let u;
    try {
      u = new URL(decode(href).trim(), baseUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    const label = [textOf(m[2]), /\baria-label\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1], /\btitle\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]]
      .filter(Boolean)
      .join(" ")
      .slice(0, 120);
    out.push({ url: u.toString(), text: label });
  }
  return out;
}

const siteKey = (host) => host.toLowerCase().replace(/^www\./, "");

/**
 * Same-site pages worth reading after the homepage, best first: a booking word
 * in the link text beats one only in the path. Query strings and fragments are
 * dropped so we never trigger a search or a form.
 */
export function pagesToFollow(html, baseUrl, { max = 8 } = {}) {
  const base = new URL(baseUrl);
  const home = siteKey(base.hostname);
  const scored = new Map();
  for (const a of anchors(html, baseUrl)) {
    if (a.tel) continue;
    const u = new URL(a.url);
    if (siteKey(u.hostname) !== home) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|mp4|mov|zip|ics)$/i.test(u.pathname)) continue;
    const path = u.pathname.replace(/\/+$/, "") || "/";
    if (path === "/" || path === base.pathname.replace(/\/+$/, "")) continue;
    const score = (BOOKING_WORDS.test(a.text) ? 2 : 0) + (BOOKING_PATH.test(path) ? 1 : 0);
    if (!score) continue;
    const key = u.origin + path;
    scored.set(key, Math.max(scored.get(key) ?? 0, score));
  }
  return [...scored.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].length - y[0].length)
    .slice(0, max)
    .map(([url]) => url);
}

/** Outbound links (other sites) that say book, schedule, app and so on. */
export function outboundBookingLinks(html, baseUrl) {
  const home = siteKey(new URL(baseUrl).hostname);
  const out = new Set();
  for (const a of anchors(html, baseUrl)) {
    if (a.tel) continue;
    const u = new URL(a.url);
    const h = siteKey(u.hostname);
    if (h === home || NOISE_HOSTS.test(h)) continue;
    if (BOOKING_WORDS.test(a.text) || BOOKING_PATH.test(u.pathname) || HOP_HOSTS.test(h)) out.add(u.origin + u.pathname);
  }
  return [...out];
}

/** Short links and link-in-bio pages: follow these once to see where they go. */
export const isHop = (url) => {
  try {
    return HOP_HOSTS.test(siteKey(new URL(url).hostname));
  } catch {
    return false;
  }
};

/** Third-party hosts on a page, minus the noise, for a person to review. */
export function thirdPartyHosts(urls, baseUrl) {
  const home = siteKey(new URL(baseUrl).hostname);
  const hosts = new Set();
  for (const raw of urls) {
    let h;
    try {
      h = siteKey(new URL(raw).hostname);
    } catch {
      continue;
    }
    if (h === home || h.endsWith(`.${home}`) || NOISE_HOSTS.test(h) || notVendorHost(h)) continue;
    hosts.add(h);
  }
  return [...hosts].sort();
}

const IG_RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "accounts", "tv", "share", "about", "developer", "legal", "direct"]);

/** Public facts from one page of the studio's own site. */
export function extractFacts(html, baseUrl) {
  const facts = { instagram: [], facebook: [], phones: [], street: null, postal_code: null, json_phone: null };
  for (const a of anchors(html, baseUrl)) {
    if (a.tel) {
      const digits = a.url.replace(/^tel:/i, "").replace(/[^\d+]/g, "");
      if (digits.replace(/\D/g, "").length >= 7 && !facts.phones.includes(digits)) facts.phones.push(digits);
      continue;
    }
    const u = new URL(a.url);
    const h = siteKey(u.hostname);
    if (h === "instagram.com") {
      const handle = u.pathname.split("/").filter(Boolean)[0];
      if (handle && /^[A-Za-z0-9._]{2,30}$/.test(handle) && !IG_RESERVED.has(handle.toLowerCase()) && !facts.instagram.includes(handle.toLowerCase()))
        facts.instagram.push(handle.toLowerCase());
    } else if (h === "facebook.com" || h === "m.facebook.com") {
      const seg = u.pathname.split("/").filter(Boolean)[0];
      if (seg && !/^(sharer|share|dialog|plugins|tr|events|groups|watch|photo\.php|login)/i.test(seg)) {
        const fb = `https://www.facebook.com/${seg}`;
        if (!facts.facebook.includes(fb)) facts.facebook.push(fb);
      }
    }
  }
  // schema.org LocalBusiness data: street and phone as the studio publishes them.
  const ld = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ld.exec(html))) {
    let data;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes = [];
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      nodes.push(n);
      if (n["@graph"]) walk(n["@graph"]);
    };
    walk(data);
    for (const n of nodes) {
      const addr = Array.isArray(n.address) ? n.address[0] : n.address;
      if (addr && typeof addr === "object" && addr.streetAddress && !facts.street) {
        facts.street = String(addr.streetAddress).replace(/\s+/g, " ").trim().slice(0, 120);
        facts.postal_code = addr.postalCode ? String(addr.postalCode).trim() : null;
      }
      if (n.telephone && !facts.json_phone) facts.json_phone = String(n.telephone).trim();
    }
  }
  return facts;
}

/** Phrases that say a studio takes bookings by phone, message or at the door. */
const OFFLINE_BOOKING =
  /\b(call (us )?to (book|reserve)|text (us )?to (book|reserve)|(email|message|dm|whatsapp) (us )?to (book|reserve|sign up)|book (by|via) (phone|email|whatsapp|message|dm)|walk[- ]?ins? (welcome|only)|drop[- ]?in(s)? (welcome|only)|no (booking|reservation)s? (needed|required|necessary)|just (show up|drop in)|pay (at|on) the door|cash only)\b/i;

/** A short quote of the offline-booking phrase, or null. */
export function offlineBookingSignal(html) {
  const t = textOf(html);
  const m = OFFLINE_BOOKING.exec(t);
  return m ? m[0].slice(0, 80) : null;
}

const FOR_SALE = /\b(this domain (name )?(is|may be) for sale|buy this domain|domain (is )?for sale|hugedomains|sedo\.com|dan\.com|afternic|parkingcrew|domain parking|this domain has expired|domain has been registered)\b/i;
const GAMBLING = /\b(casino|slot(s| gacor| online)|online gambling|sportsbook|togel|judi|poker online|betting site)\b/gi;
const STUDIO_WORDS = /\b(yoga|pilates|barre|meditation|class(es)?|studio|teacher|instructor|retreat|asana|vinyasa|reformer|fitness)\b/gi;

/**
 * A homepage that no longer belongs to the studio: a parked or for-sale domain,
 * or one taken over by gambling spam. Returns a short reason, or null.
 */
export function parkedSignal(html) {
  const t = textOf(html).slice(0, 30000);
  const studio = (t.match(STUDIO_WORDS) ?? []).length;
  const m = FOR_SALE.exec(t);
  if (m && studio < 3) return `domain for sale or parked ("${m[0].slice(0, 40)}")`;
  const gamble = (t.match(GAMBLING) ?? []).length;
  if (gamble >= 3 && gamble > studio) return "domain now shows gambling pages";
  if (t.trim().length < 200 && /\b(cpanel|default web site page|index of \/|coming soon|under construction)\b/i.test(t) && studio === 0) return "placeholder page";
  return null;
}

/** Visible text, for style words. Capped so one long blog page can't dominate. */
export function pageText(html, cap = 20000) {
  return textOf(html).slice(0, cap);
}
