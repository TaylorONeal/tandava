/**
 * The store buttons for Tandava Studio.
 *
 * Coming soon: a plain label, no store artwork (a badge is only for apps that
 * are on that store). Live: the official App Store and Google Play badges,
 * served from public/badges and linked to the listings.
 * The switch is VITE_STUDIO_APP_LIVE (src/config/studioApp.ts).
 *
 * The App Store link carries campaign tags (pt, ct, mt) when a provider token
 * is configured, and the Play link carries utm tags in its referrer. Both use
 * the visitor's original campaign when there is one
 * (src/lib/analytics/storeLinks.ts). Clicks are counted as store_click.
 */
import { useMemo } from "react";
import { Smartphone } from "lucide-react";
import { STUDIO_APP_APPLE_ID, STUDIO_APP_PLAY_PACKAGE, STUDIO_APP, STUDIO_APP_LIVE, studioAppAvailability } from "@/config/studioApp";
import { WEB_ANALYTICS } from "@/config/analytics";
import { readFirstTouch } from "@/lib/analytics/appContext";
import { appStoreUrl, playStoreUrl, siteCampaign } from "@/lib/analytics/storeLinks";

export function StudioAppBadge({
  live = STUDIO_APP_LIVE,
  className = "",
  placement = "app_badge",
}: { live?: boolean; className?: string; placement?: string }) {
  const links = useMemo(() => {
    const campaign = siteCampaign(placement, readFirstTouch()?.campaign);
    return {
      ios: appStoreUrl({ appId: STUDIO_APP_APPLE_ID, providerToken: WEB_ANALYTICS.appStoreProviderToken, campaign }),
      android: playStoreUrl({ packageName: STUDIO_APP_PLAY_PACKAGE, source: "tandava_site", medium: "referral", campaign }),
    };
  }, [placement]);
  if (live) {
    return (
      <span className={`inline-flex flex-wrap items-center gap-3 ${className}`} data-placement={placement}>
        <a href={links.ios} target="_blank" rel="noopener noreferrer" className="inline-block" data-testid="studio-app-badge-live">
          <img src={STUDIO_APP.badgeUrl} alt={STUDIO_APP.badgeAlt} width={120} height={40} className="h-10 w-auto max-w-none" />
        </a>
        <a href={links.android} target="_blank" rel="noopener noreferrer" className="inline-block" data-testid="studio-app-badge-play">
          <img src={STUDIO_APP.playBadgeUrl} alt={STUDIO_APP.playBadgeAlt} width={135} height={40} className="h-10 w-auto max-w-none" />
        </a>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex h-10 items-center gap-2 rounded-xl border-2 border-current px-3 text-sm font-bold ${className}`}
      data-testid="studio-app-badge-soon"
    >
      <Smartphone className="h-4 w-4" aria-hidden />
      {studioAppAvailability(false)}
    </span>
  );
}
