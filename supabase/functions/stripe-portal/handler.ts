/**
 * Stripe Customer Portal Launcher (Supabase Edge Function)
 *
 * Returns a Stripe Billing Portal URL so a member can manage their own
 * subscription (update card, cancel, view invoices). The caller is identified
 * by their Supabase JWT. Resolve the customer only from the selected
 * membership owned by that profile in the specified studio.
 *
 * Deploy: supabase functions deploy stripe-portal
 * Secrets:
 *   supabase secrets set STRIPE_SECRET_KEY=sk_...
 *   supabase secrets set APP_URL=https://yourstudio.com
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@14?target=deno";
import { safeReturnUrl } from "../_shared/urls.ts";
import { THIS_APP } from "../../../src/lib/stripeAppScope.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const appUrl = Deno.env.get("APP_URL") ?? "http://localhost:8080";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface BillingOwner {
  profileId: string;
  studioId: string;
  membershipId: string;
  planId: string;
  subscriptionId: string;
  scope: string;
  native: boolean;
}

// Both checkout generations supply subscription ownership. A Customer
// created by Checkout can legitimately have empty metadata.
function matchesOwner(
  metadata: Record<string, string> | null | undefined,
  owner: BillingOwner,
  source: "customer" | "subscription",
): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  if (metadata.app !== undefined && metadata.app !== THIS_APP) return false;
  if (metadata.subscription_id !== undefined && metadata.subscription_id !== owner.subscriptionId) return false;
  if (source === "subscription") {
    if (metadata.type !== "membership") return false;
    if (owner.native && metadata.purchase_scope !== "in_person") return false;
  }

  const expected = {
    profile_id: owner.profileId,
    studio_id: owner.studioId,
    membership_type_id: owner.planId,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (source === "customer" && metadata[key] === undefined) continue;
    if (typeof metadata[key] !== "string" || metadata[key].toLowerCase() !== value) return false;
  }
  if (metadata.membership_id !== undefined && (typeof metadata.membership_id !== "string"
      || metadata.membership_id.toLowerCase() !== owner.membershipId)) return false;
  return metadata.purchase_scope === undefined || metadata.purchase_scope === owner.scope;
}

function cannotVerify() {
  return json({ error: "We couldn't verify this membership. Contact your studio for billing help." }, 409);
}

function unavailable(stage: string) {
  // Only internal stage names, never exceptions, account identifiers or session URLs.
  console.error("[stripe-portal] unavailable", stage);
  return json({ error: "Billing is temporarily unavailable. Please try again." }, 503);
}

export async function handlePortal(req: Request, nativePortal = false): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let stage = "authentication";
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return json({ error: "Not authenticated" }, 401);

    const payload: unknown = await req.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return json({ error: "Choose the membership to manage" }, 400);
    }
    const { studioId, membershipId, nativeApp, returnUrl: requestedReturn } = payload as Record<string, unknown>;
    if (typeof studioId !== "string" || !UUID.test(studioId)
        || typeof membershipId !== "string" || !UUID.test(membershipId)) {
      return json({ error: "Choose the membership to manage" }, 400);
    }
    const returnUrl = nativePortal
      ? `${appUrl}/checkout/return?app=${nativeApp === "studio" ? "studio" : "member"}&billing=1`
      : safeReturnUrl(requestedReturn, `${appUrl}/account`, appUrl);

    stage = "membership";
    const db = createClient(supabaseUrl, serviceKey);
    const { data: membership, error } = await db
      .from("memberships")
      .select("stripe_subscription_id, membership_type_id, purchase_scope")
      .eq("profile_id", user.id)
      .eq("studio_id", studioId)
      .eq("id", membershipId)
      .not("stripe_subscription_id", "is", null)
      .maybeSingle();
    if (error) return unavailable(stage);
    if (!membership?.stripe_subscription_id) return json({ error: "No subscription found" }, 404);
    if (nativePortal && membership.purchase_scope !== "in_person") {
      return json({ error: "Only in-person memberships can be managed here" }, 409);
    }

    const subscriptionId = membership.stripe_subscription_id;
    if (typeof subscriptionId !== "string" || !/^sub_[a-zA-Z0-9]+$/.test(subscriptionId)
        || typeof membership.membership_type_id !== "string" || !UUID.test(membership.membership_type_id)) {
      return cannotVerify();
    }
    // The schema has no unique constraint on stripe_subscription_id. Check all
    // studios and profiles, projecting only the keys needed to reject ambiguity.
    stage = "subscription link";
    const { data: links, count, error: linkError } = await db.from("memberships")
      .select("id", { count: "exact" }).eq("stripe_subscription_id", subscriptionId).limit(2);
    if (linkError) return unavailable(stage);
    if (count !== 1 || links?.length !== 1 || links[0].id !== membershipId.toLowerCase()) return cannotVerify();

    stage = "configuration";
    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
    let configurationId: string | undefined;
    if (nativePortal) {
      configurationId = Deno.env.get("NATIVE_BILLING_PORTAL_CONFIGURATION");
      if (!configurationId) return json({ error: "In-app billing management is not available yet" }, 503);
      const configuration = await stripe.billingPortal.configurations.retrieve(configurationId);
      if (!configuration.active || configuration.features.subscription_update?.enabled !== false
          || configuration.features.subscription_cancel?.enabled !== true) {
        return json({ error: "In-app billing management is not available yet" }, 503);
      }
    }

    stage = "subscription";
    const owner: BillingOwner = {
      profileId: user.id.toLowerCase(), studioId: studioId.toLowerCase(),
      membershipId: membershipId.toLowerCase(), planId: membership.membership_type_id.toLowerCase(),
      scope: membership.purchase_scope, subscriptionId, native: nativePortal,
    };
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["customer"] });
    if (subscription.id !== subscriptionId || !matchesOwner(subscription.metadata, owner, "subscription")) {
      return cannotVerify();
    }

    stage = "customer";
    const reference = subscription.customer;
    const customerId = typeof reference === "string" ? reference : reference?.id;
    if (typeof customerId !== "string" || !/^cus_[a-zA-Z0-9]+$/.test(customerId)) return cannotVerify();
    const customer = typeof reference === "string" ? await stripe.customers.retrieve(reference) : reference;
    if (!customer || customer.deleted || customer.id !== customerId
        || !matchesOwner(customer.metadata, owner, "customer")) return cannotVerify();

    // Portal sessions are customer-wide. Even a canceled second subscription
    // can leave billing history. Never issue a session on incomplete evidence.
    stage = "customer subscriptions";
    const page = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 2 });
    if (page.has_more !== false || page.data.length !== 1 || page.data[0].id !== subscriptionId
        || !matchesOwner(page.data[0].metadata, owner, "subscription")) {
      return cannotVerify();
    }
    const listed = page.data[0].customer;
    if (typeof listed === "string" ? listed !== customerId
      : !listed || listed.deleted || listed.id !== customerId || !matchesOwner(listed.metadata, owner, "customer")) {
      return cannotVerify();
    }

    stage = "session";
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      ...(configurationId ? { configuration: configurationId } : {}),
      return_url: returnUrl,
    });
    const url = new URL(session.url);
    if (session.customer !== customerId || url.protocol !== "https:" || url.host !== "billing.stripe.com"
        || url.username || url.password) {
      return unavailable(stage);
    }
    return json({ url: session.url });
  } catch {
    return unavailable(stage);
  }
}
