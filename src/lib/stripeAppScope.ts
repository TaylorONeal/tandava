/**
 * One Stripe account can serve more than one app. Every webhook endpoint on the
 * account receives every event, so each app marks the objects it creates with
 * `metadata.app` and ignores objects another app marked.
 *
 * Tandava's own objects carry no `app` key (or `app: "tandava"`), so everything
 * created before this rule, and everything Tandava creates now, still counts as ours.
 */
export const THIS_APP = "tandava";

type WithMetadata = { metadata?: Record<string, string> | null } | null | undefined;

/** The app named on an object's metadata, or null when it names none. */
export function appOf(obj: WithMetadata): string | null {
  const app = obj?.metadata?.app;
  return typeof app === "string" && app.trim() !== "" ? app.trim() : null;
}

/** True when the object is marked as belonging to a different app. */
export function belongsToOtherApp(obj: WithMetadata): boolean {
  const app = appOf(obj);
  return app !== null && app !== THIS_APP;
}

/**
 * True when an invoice belongs to a subscription another app created. Stripe copies
 * the subscription's metadata onto the invoice, under `subscription_details` on
 * older API versions and `parent.subscription_details` on newer ones.
 */
export function invoiceBelongsToOtherApp(invoice: {
  metadata?: Record<string, string> | null;
  subscription_details?: WithMetadata;
  parent?: { subscription_details?: WithMetadata } | null;
}): boolean {
  return (
    belongsToOtherApp(invoice) ||
    belongsToOtherApp(invoice.subscription_details) ||
    belongsToOtherApp(invoice.parent?.subscription_details)
  );
}
