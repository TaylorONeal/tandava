/**
 * Tandava Studio, the staff app (iPhone and Android). One switch for launch day.
 *
 * VITE_STUDIO_APP_LIVE=true shows the official App Store and Google Play badges
 * and links on the site, the prerendered HTML, llms.txt and the structured
 * data. Without it every page says "Coming soon to the App Store". The hosted
 * site's build turns it on (scripts/build-vercel.mjs); self-hosted copies stay
 * off, since the app only works with the hosted backend.
 *
 * Read by the browser (import.meta.env) and by the postbuild scripts
 * (process.env), so keep this file free of browser-only imports.
 */

/** App Store Connect record "Tandava Studio", Apple ID 6831459731. */
export const STUDIO_APP_APPLE_ID = "6831459731";

/** Google Play package. The listing is public since Nov 19, 2026. */
export const STUDIO_APP_PLAY_PACKAGE = "com.tandava.studio";

export const STUDIO_APP = {
  name: "Tandava Studio",
  platform: "iPhone and Android",
  appStoreUrl: `https://apps.apple.com/app/id${STUDIO_APP_APPLE_ID}`,
  playUrl: `https://play.google.com/store/apps/details?id=${STUDIO_APP_PLAY_PACKAGE}`,
  /**
   * Official store artwork, served from this site so a vendor's image host
   * can't break the download buttons. Both stores ask that a badge is used
   * unaltered and only for an app that is on that store.
   */
  badgeUrl: "/badges/app-store.svg",
  badgeAlt: "Download on the App Store",
  playBadgeUrl: "/badges/google-play.svg",
  playBadgeAlt: "Get it on Google Play",
} as const;

/** Pure, so the browser and the build scripts read the flag the same way. */
export function isStudioAppLive(raw: string | undefined | null): boolean {
  return String(raw ?? "").trim().toLowerCase() === "true";
}

function readFlag(): string | undefined {
  // Vite inlines import.meta.env at build time. In the Node postbuild scripts
  // import.meta.env is undefined, so fall back to process.env.
  // Keep the literal `import.meta.env` so Vite can inline it.
  const viteEnv = import.meta.env as Record<string, string | undefined> | undefined;
  const fromVite = viteEnv?.VITE_STUDIO_APP_LIVE;
  if (fromVite !== undefined) return fromVite;
  const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return nodeEnv?.VITE_STUDIO_APP_LIVE;
}

export const STUDIO_APP_LIVE = isStudioAppLive(readFlag());

/**
 * Safari's Smart App Banner for Tandava Studio, on the staff pages only
 * (/manage and below). Same switch as the badge: nothing until the app is live,
 * and never inside the native apps (nativeApp is set there).
 * Returns the `content` of <meta name="apple-itunes-app">, or null.
 */
export function studioAppBannerContent(pathname: string, live: boolean, nativeApp: string | null): string | null {
  if (!live || nativeApp) return null;
  if (pathname !== "/manage" && !pathname.startsWith("/manage/")) return null;
  return `app-id=${STUDIO_APP_APPLE_ID}`;
}

/** The one line every page uses for the app's availability. */
export function studioAppAvailability(live: boolean = STUDIO_APP_LIVE): string {
  return live ? "On the App Store and Google Play" : "Coming soon to the App Store";
}
