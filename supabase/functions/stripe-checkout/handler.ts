/**
 * Stripe Checkout Session Creator (Supabase Edge Function)
 *
 * Creates Stripe Checkout sessions for the three purchase types the
 * frontend (src/lib/stripe.ts) can initiate:
 *   - drop_in     — single class, one-time payment
 *   - membership  — recurring subscription
 *   - class_pack  — bundle of classes, one-time payment
 *
 * The caller is identified by their Supabase JWT (sent automatically by
 * supabase-js `functions.invoke`). All prices are read server-side from the
 * database so the client can never set its own amount.
 *
 * Connect modes (STRIPE_CONNECT_MODE):
 *   - "platform" (default, hosted multi-studio): a studio can only be paid
 *     once Stripe reports `charges_enabled` for its connected account
 *     (studios.stripe_charges_enabled, kept current by the webhook). Money is
 *     routed with destination charges (transfer_data) and an optional platform
 *     fee (PLATFORM_FEE_BPS). A studio that is not ready gets a 409 rather
 *     than silently charging the platform account.
 *   - "direct" (single-studio self-host): the deploying studio's own Stripe
 *     key is the platform key; charge directly with no transfer.
 *
 * Return URLs are restricted to APP_URL and its subdomains (see _shared/urls.ts).
 * A buyer has one open Checkout Session per item: a double click, a retry or a
 * second device reuses it until it ends (see attempts.ts, table checkout_attempts).
 *
 * Deploy: supabase functions deploy stripe-checkout
 * Secrets:
 *   supabase secrets set STRIPE_SECRET_KEY=sk_...
 *   supabase secrets set APP_URL=https://yourstudio.com   # for success/cancel
 *   supabase secrets set PLATFORM_FEE_BPS=0               # optional, platform mode
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@14?target=deno";
import { safeReturnUrl } from "../_shared/urls.ts";
import { openCheckout, type CheckoutItem } from "./attempts.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
});

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const appUrl = Deno.env.get("APP_URL") ?? "http://localhost:8080";
const platformFeeBps = parseInt(Deno.env.get("PLATFORM_FEE_BPS") ?? "0", 10);
const connectMode = (Deno.env.get("STRIPE_CONNECT_MODE") ?? "platform").toLowerCase();

class PaymentsUnavailable extends Error {}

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

// Map the studio's billing cycle to a Stripe recurring interval.
function recurringFor(cycle: string): { interval: string; interval_count: number } {
  switch (cycle) {
    case "weekly":
      return { interval: "week", interval_count: 1 };
    case "quarterly":
      return { interval: "month", interval_count: 3 };
    case "annual":
      return { interval: "year", interval_count: 1 };
    case "monthly":
    default:
      return { interval: "month", interval_count: 1 };
  }
}

export async function handleCheckout(req: Request, nativePurchase = false): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  // ---- Identify the caller from their JWT ----
  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();

  if (userError || !user) {
    return json({ error: "Not authenticated" }, 401);
  }
  const profileId = user.id;

  // Service-role client for trusted price/account reads.
  const db = createClient(supabaseUrl, serviceKey);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.type !== "string") {
    return json({ error: "Invalid checkout request" }, 400);
  }
  const type = payload.type;
  if (nativePurchase && !["drop_in", "class_pack", "membership"].includes(type)) {
    return json({ error: "This purchase is not available in the app" }, 400);
  }
  const purchaseChannel = nativePurchase ? "native" : "web";
  const scopeUnavailable = () => json({ error: "Only confirmed in-person services can be purchased in the app" }, 409);
  const nativeReturn = `${appUrl}/checkout/return?app=${payload.nativeApp === "studio" ? "studio" : "member"}`;
  const successUrl = nativePurchase ? nativeReturn : safeReturnUrl(
    payload.successUrl,
    `${appUrl}/account?checkout=success`,
    appUrl,
  );
  const cancelUrl = nativePurchase ? `${nativeReturn}&cancelled=1` : safeReturnUrl(
    payload.cancelUrl,
    `${appUrl}/schedule?checkout=cancelled`,
    appUrl,
  );
  const respond = async (want: Omit<CheckoutItem, "profileId">): Promise<Response> => {
    const result = await openCheckout(db, stripe, { ...want, profileId });
    if ("url" in result) return json({ url: result.url });
    return json({
      error: result.conflict === "bought"
        ? "You already have this. Check your account."
        : "Your payment is being confirmed. Check your account before paying again.",
    }, 409);
  };

  try {
    // Resolve studio + Stripe Connect routing once we know the studio id.
    /**
     * The page's analytics visit (PRD-024), credited as the converting session
     * on the purchase. Trusted only if the session is at this studio and
     * belongs to this person (their linked browser or the visitor id sent).
     */
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const claimedVisitor = typeof payload.visitorId === "string" && UUID_RE.test(payload.visitorId) ? payload.visitorId : null;
    const claimedSession = typeof payload.sessionId === "string" && UUID_RE.test(payload.sessionId) ? payload.sessionId : null;
    const attributionFor = async (studioId: string): Promise<Record<string, string>> => {
      const out: Record<string, string> = {};
      if (claimedVisitor) {
        // Only a browser id that isn't someone else's.
        // A failed lookup is not "unowned": fail closed, as express-book does.
        const { data: owner, error: ownerError } = await db
          .from("profile_visitors").select("profile_id").eq("visitor_id", claimedVisitor).maybeSingle();
        if (!ownerError && (!owner || owner.profile_id === profileId)) out.visitor_id = claimedVisitor;
      }
      if (claimedSession) {
        const { data: sess } = await db
          .from("analytics_sessions")
          .select("id, visitor_id, profile_id")
          .eq("id", claimedSession)
          .eq("studio_id", studioId)
          .maybeSingle();
        if (sess) {
          let mine = sess.profile_id === profileId || (out.visitor_id && sess.visitor_id === out.visitor_id);
          if (!mine) {
            const { data: link } = await db
              .from("profile_visitors")
              .select("visitor_id")
              .eq("profile_id", profileId)
              .eq("visitor_id", sess.visitor_id)
              .maybeSingle();
            mine = Boolean(link);
          }
          if (mine) out.session_id = sess.id;
        }
      }
      return out;
    };

    const connectFor = async (studioId: string) => {
      const { data: studio } = await db
        .from("studios")
        .select("stripe_account_id, stripe_charges_enabled, currency")
        .eq("id", studioId)
        .single();
      const currency = (studio?.currency ?? "USD").toLowerCase();
      if (connectMode === "direct") return { currency, connected: null };
      if (!studio?.stripe_account_id || !studio?.stripe_charges_enabled) {
        throw new PaymentsUnavailable("This studio cannot accept online payments yet.");
      }
      return { currency, connected: studio.stripe_account_id as string };
    };

    if (type === "drop_in") {
      const occurrenceId = payload.occurrenceId ?? payload.classId;
      if (typeof occurrenceId !== "string" || !occurrenceId.trim()) return json({ error: "Missing occurrenceId" }, 400);

      const { data: occ } = await db
        .from("class_occurrences")
        .select("id, studio_id, offering_id, is_cancelled")
        .eq("id", occurrenceId)
        .single();
      if (!occ) return json({ error: "Class not found" }, 404);
      if (occ.is_cancelled) return json({ error: "Class is cancelled" }, 409);

      // Prevent a duplicate booking. Past cancelled rows are allowed (a student may re-book).
      const alreadyBooked = async () => {
        const { data: existing, error: bookingError } = await db
          .from("bookings")
          .select("id")
          .eq("class_occurrence_id", occurrenceId)
          .eq("profile_id", profileId)
          .not("status", "in", "(cancelled,late_cancel)")
          .limit(1);
        if (bookingError || !Array.isArray(existing)) throw new Error("Could not verify bookings");
        return existing.length > 0;
      };
      if (await alreadyBooked()) return json({ error: "You are already booked for this class" }, 409);

      const { data: offering } = await db
        .from("offerings")
        .select("name, drop_in_price_cents, purchase_scope, is_active")
        .eq("id", occ.offering_id)
        .single();
      if (nativePurchase && (offering?.purchase_scope !== "in_person" || offering?.is_active === false)) return scopeUnavailable();
      const amount = offering?.drop_in_price_cents ?? 0;
      if (!amount) return json({ error: "Drop-in price not configured" }, 422);

      const { currency, connected } = await connectFor(occ.studio_id as string);

      // Take the seat BEFORE the student pays (migration 00033). Runs as the caller, so
      // hold_spot sees auth.uid(). It refuses full classes, which closes the paid-but-full gap.
      const { error: holdError } = await userClient.rpc("hold_spot", { p_occurrence_id: occurrenceId });
      if (holdError) {
        const message = holdError.message;
        if (/class is full/i.test(message)) return json({ error: "Class is full" }, 409);
        if (/already booked/i.test(message)) return json({ error: "Already booked for this class" }, 409);
        if (/too many held seats/i.test(message)) return json({ error: "Finish an existing checkout before holding another seat." }, 409);
        if (/started|cancelled/i.test(message)) return json({ error: "This class is no longer available." }, 409);
        return json({ error: "Could not reserve a seat. Please try again." }, 503);
      }

      return await respond({ studioId: occ.studio_id as string, item: `drop_in:${occurrenceId}`, params: {
        // Stripe requires >= 30 minutes; the 35 minute hold outlives the session by design.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency,
              unit_amount: amount,
              product_data: { name: `Drop-in: ${offering?.name ?? "Class"}` },
            },
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: profileId,
        metadata: {
          type: "drop_in",
          purchase_scope: offering?.purchase_scope ?? "unknown",
          purchase_channel: purchaseChannel,
          occurrence_id: occurrenceId,
          profile_id: profileId,
          studio_id: occ.studio_id as string,
          ...(await attributionFor(occ.studio_id as string)),
          amount_cents: String(amount),
          platform_fee_cents: String(Math.round((amount * platformFeeBps) / 10000)),
        },
        ...(connected
          ? {
              payment_intent_data: {
                application_fee_amount: Math.round((amount * platformFeeBps) / 10000),
                transfer_data: { destination: connected },
              },
            }
          : {}),
      }, alreadyBought: alreadyBooked });
    }

    if (type === "membership") {
      const membershipTypeId = payload.membershipTypeId ?? payload.planId;
      if (typeof membershipTypeId !== "string" || !membershipTypeId.trim()) return json({ error: "Missing membershipTypeId" }, 400);

      const { data: mt } = await db
        .from("membership_types")
        .select("name, price_cents, billing_cycle, trial_days, studio_id, is_active, purchase_scope")
        .eq("id", membershipTypeId)
        .single();
      if (!mt) return json({ error: "Membership plan not found" }, 404);
      if (nativePurchase && mt.purchase_scope !== "in_person") return scopeUnavailable();
      // Owners turn plans off in Classes and pricing; a stale page must not sell one.
      if (mt.is_active === false) return json({ error: "This membership is no longer on sale" }, 409);

      // One subscription per plan: a second one would bill the same member twice.
      const alreadyMember = async () => {
        const { data: held, error: heldError } = await db
          .from("memberships")
          .select("id")
          .eq("profile_id", profileId)
          .eq("membership_type_id", membershipTypeId)
          .not("stripe_subscription_id", "is", null)
          .in("status", ["active", "past_due", "paused"])
          .limit(1);
        if (heldError || !Array.isArray(held)) throw new Error("Could not verify memberships");
        return held.length > 0;
      };
      if (await alreadyMember()) return json({ error: "You already have this membership. Manage it from your account." }, 409);

      const { currency, connected } = await connectFor(mt.studio_id as string);
      const recurring = recurringFor(mt.billing_cycle as string);

      return await respond({ studioId: mt.studio_id as string, item: `membership:${membershipTypeId}`, params: {
        mode: "subscription",
        line_items: [
          {
            price_data: {
              currency,
              unit_amount: mt.price_cents as number,
              recurring,
              product_data: { name: mt.name as string, ...(mt.purchase_scope === "in_person" ? { description: "In-person classes only. Online classes and recordings are not included." } : {}) },
            },
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: profileId,
        subscription_data: {
          ...(mt.trial_days && (mt.trial_days as number) > 0
            ? { trial_period_days: mt.trial_days as number }
            : {}),
          metadata: {
            type: "membership",
            purchase_scope: mt.purchase_scope ?? "unknown",
            purchase_channel: purchaseChannel,
            membership_type_id: membershipTypeId,
            billing_cycle: mt.billing_cycle as string,
            profile_id: profileId,
            studio_id: mt.studio_id as string,
            ...(await attributionFor(mt.studio_id as string)),
          },
          ...(connected
            ? {
                application_fee_percent: platformFeeBps / 100,
                transfer_data: { destination: connected },
              }
            : {}),
        },
        metadata: {
          type: "membership",
            purchase_scope: mt.purchase_scope ?? "unknown",
            purchase_channel: purchaseChannel,
          membership_type_id: membershipTypeId,
          billing_cycle: mt.billing_cycle as string,
          profile_id: profileId,
          studio_id: mt.studio_id as string,
          ...(await attributionFor(mt.studio_id as string)),
        },
      }, alreadyBought: alreadyMember });
    }

    if (type === "class_pack") {
      const classPackTypeId = payload.classPackTypeId ?? payload.planId;
      if (typeof classPackTypeId !== "string" || !classPackTypeId.trim()) return json({ error: "Missing classPackTypeId" }, 400);

      const { data: pt } = await db
        .from("class_pack_types")
        .select("name, price_cents, class_count, validity_days, studio_id, is_active, purchase_scope")
        .eq("id", classPackTypeId)
        .single();
      if (!pt) return json({ error: "Class pack not found" }, 404);
      if (nativePurchase && pt.purchase_scope !== "in_person") return scopeUnavailable();
      if (pt.is_active === false) return json({ error: "This class pack is no longer on sale" }, 409);

      const { currency, connected } = await connectFor(pt.studio_id as string);
      const amount = pt.price_cents as number;

      return await respond({ studioId: pt.studio_id as string, item: `class_pack:${classPackTypeId}`, params: {
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency,
              unit_amount: amount,
              product_data: {
                name: `${pt.name} (${pt.class_count} classes)`,
                ...(pt.purchase_scope === "in_person" ? { description: "In-person classes only. Online classes and recordings are not included." } : {}),
              },
            },
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: profileId,
        metadata: {
          type: "class_pack",
          purchase_scope: pt.purchase_scope ?? "unknown",
          purchase_channel: purchaseChannel,
          class_pack_type_id: classPackTypeId,
          // Terms shown at checkout; fulfillment uses these, not the row as edited later (00042).
          class_count: String(pt.class_count),
          validity_days: String(pt.validity_days ?? 90),
          profile_id: profileId,
          studio_id: pt.studio_id as string,
          ...(await attributionFor(pt.studio_id as string)),
          platform_fee_cents: String(Math.round((amount * platformFeeBps) / 10000)),
        },
        ...(connected
          ? {
              payment_intent_data: {
                application_fee_amount: Math.round((amount * platformFeeBps) / 10000),
                transfer_data: { destination: connected },
              },
            }
          : {}),
      } });
    }

    if (type === "workshop") {
      const eventId = String(payload.eventId ?? "");
      if (!eventId) return json({ error: "Missing eventId" }, 400);
      const tierId = payload.tierId ? String(payload.tierId) : null;
      const paymentOption = String(payload.paymentOption ?? "full");
      const sessionNumbers = Array.isArray(payload.sessionNumbers) ? payload.sessionNumbers : [];

      const { data: ev } = await db
        .from("events")
        .select(
          "id, studio_id, title, price_cents, member_price_cents, early_bird_price_cents, early_bird_ends_at, deposit_cents, capacity, registered_count, status, registration_opens_at, registration_closes_at",
        )
        .eq("id", eventId)
        .single();
      if (!ev) return json({ error: "Event not found" }, 404);

      // Registration window + capacity.
      const nowMs = Date.now();
      if (["draft", "cancelled", "completed"].includes(ev.status)) {
        return json({ error: "Registration is closed" }, 409);
      }
      if (ev.registration_opens_at && nowMs < new Date(ev.registration_opens_at).getTime()) {
        return json({ error: "Registration is not open yet" }, 409);
      }
      if (ev.registration_closes_at && nowMs > new Date(ev.registration_closes_at).getTime()) {
        return json({ error: "Registration has closed" }, 409);
      }
      if ((ev.registered_count ?? 0) >= (ev.capacity ?? 0)) {
        return json({ error: "This event is full" }, 409);
      }

      // Already registered?
      const alreadyRegistered = async () => {
        const { data: existingReg, error: regError } = await db
          .from("event_registrations")
          .select("id, status")
          .eq("event_id", eventId)
          .eq("profile_id", profileId)
          .maybeSingle();
        if (regError) throw new Error("Could not verify registrations");
        return Boolean(existingReg && existingReg.status !== "cancelled");
      };
      if (await alreadyRegistered()) return json({ error: "You are already registered for this event" }, 409);

      // Optional tier.
      let tier: { price_cents: number; member_price_cents: number | null } | null = null;
      if (tierId) {
        const { data: t } = await db
          .from("event_pricing_tiers")
          .select("price_cents, member_price_cents")
          .eq("id", tierId)
          .eq("event_id", eventId)
          .single();
        if (!t) return json({ error: "Pricing tier not found" }, 404);
        tier = t;
      }

      // Server-side member detection (never trust the client).
      const { data: activeMem } = await db
        .from("memberships")
        .select("id")
        .eq("profile_id", profileId)
        .eq("studio_id", ev.studio_id)
        .eq("status", "active")
        .limit(1);
      const isMember = Boolean(activeMem && activeMem.length > 0);

      // Resolve the applicable price (lowest of regular / early-bird / member).
      const regular = tier ? tier.price_cents : (ev.price_cents as number);
      const memberPrice = tier ? tier.member_price_cents : ev.member_price_cents;
      const earlyBirdActive =
        !tier &&
        ev.early_bird_price_cents != null &&
        (!ev.early_bird_ends_at || nowMs <= new Date(ev.early_bird_ends_at).getTime());
      let applied = regular;
      if (earlyBirdActive) applied = Math.min(applied, ev.early_bird_price_cents as number);
      if (isMember && memberPrice != null) applied = Math.min(applied, memberPrice);

      // Deposit vs full.
      const deposit = ev.deposit_cents as number | null;
      const useDeposit =
        paymentOption === "deposit" && deposit != null && deposit > 0 && deposit < applied;
      const dueNow = useDeposit ? (deposit as number) : applied;
      const balanceDue = useDeposit ? applied - (deposit as number) : 0;

      const { currency, connected } = await connectFor(ev.studio_id as string);

      return await respond({ studioId: ev.studio_id as string, item: `workshop:${eventId}`, params: {
        mode: "payment",
        line_items: [
          {
            price_data: {
              currency,
              unit_amount: dueNow,
              product_data: {
                name: useDeposit ? `Deposit: ${ev.title}` : (ev.title as string),
              },
            },
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: profileId,
        metadata: {
          type: "workshop",
          event_id: eventId,
          studio_id: ev.studio_id as string,
          ...(await attributionFor(ev.studio_id as string)),
          profile_id: profileId,
          tier_id: tierId ?? "",
          amount_cents: String(dueNow),
          balance_due_cents: String(balanceDue),
          session_numbers: sessionNumbers.join(","),
        },
        ...(connected
          ? {
              payment_intent_data: {
                application_fee_amount: Math.round((dueNow * platformFeeBps) / 10000),
                transfer_data: { destination: connected },
              },
            }
          : {}),
      }, alreadyBought: alreadyRegistered });
    }

    return json({ error: `Unknown checkout type: ${type}` }, 400);
  } catch (err) {
    if (err instanceof PaymentsUnavailable) return json({ error: err.message }, 409);
    console.error("[stripe-checkout] checkout unavailable");
    return json({ error: "Checkout unavailable. Check your bookings before retrying." }, 503);
  }
}
