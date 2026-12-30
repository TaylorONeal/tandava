/**
 * One open Checkout Session per buyer and item (table checkout_attempts, 00059).
 *
 * The attempt row is claimed before Stripe is called, and its unique key makes the
 * database pick a single winner when requests arrive together. The row id is the
 * Stripe idempotency key and the row keeps the exact request, so whoever continues
 * an attempt gets the same session back. A link is returned only once its session is
 * recorded on a row that still exists.
 *
 * The row is removed when the session ends: by fulfilment (fulfill_stripe_checkout),
 * or here when Stripe says it expired, failed, or its terms are out of date.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type Stripe from "https://esm.sh/stripe@14?target=deno";

export interface CheckoutItem {
  profileId: string;
  studioId: string;
  /** What is being bought, for example "membership:<plan id>". */
  item: string;
  params: Stripe.Checkout.SessionCreateParams;
  /** True when a completed purchase already covers this item. Checked again after claiming. */
  alreadyBought?: () => Promise<boolean>;
}

export type CheckoutResult = { url: string } | { conflict: "confirming" | "bought" };

interface AttemptRow {
  id: string;
  terms: string;
  params: Stripe.Checkout.SessionCreateParams;
  stripe_session_id: string | null;
}

const COLUMNS = "id, terms, params, stripe_session_id";

/** What the buyer agreed to. The visit credited and the expiry time are not terms. */
async function termsOf(params: Stripe.Checkout.SessionCreateParams): Promise<string> {
  const skip = new Set(["visitor_id", "session_id", "expires_at"]);
  const text = JSON.stringify(params, (key, value) => (skip.has(key) ? undefined : value));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function openCheckout(db: SupabaseClient, stripe: Stripe, want: CheckoutItem): Promise<CheckoutResult> {
  const terms = await termsOf(want.params);

  const drop = async (id: string) => {
    const { error } = await db.from("checkout_attempts").delete().eq("id", id);
    if (error) throw new Error("Could not close a checkout attempt");
  };

  // Each pass either answers or removes an attempt that has ended.
  for (let pass = 0; pass < 4; pass++) {
    const inserted = await db.from("checkout_attempts")
      .insert({ profile_id: want.profileId, studio_id: want.studioId, item_key: want.item, terms, params: want.params })
      .select(COLUMNS).single();
    const isNew = !inserted.error;
    let attempt = inserted.data as AttemptRow | null;
    if (inserted.error) {
      if (inserted.error.code !== "23505") throw new Error("Could not record a checkout attempt");
      const open = await db.from("checkout_attempts").select(COLUMNS)
        .eq("profile_id", want.profileId).eq("item_key", want.item).maybeSingle();
      if (open.error) throw new Error("Could not read the open checkout attempt");
      attempt = open.data as AttemptRow | null;
    }
    if (!attempt) continue; // It ended between the two reads.

    // A purchase can complete between the caller's own check and this claim.
    if (isNew && want.alreadyBought && await want.alreadyBought()) {
      await drop(attempt.id);
      return { conflict: "bought" };
    }

    let sessionId = attempt.stripe_session_id;
    if (!sessionId) {
      let created: Stripe.Checkout.Session;
      try {
        // The stored request, not ours: one key must always carry the same parameters.
        created = await stripe.checkout.sessions.create(attempt.params, {
          idempotencyKey: `checkout:${attempt.id}`,
          maxNetworkRetries: 3, // also waits out a simultaneous request with this key
        });
      } catch (err) {
        // Stripe answered with a refusal, so there is no session behind this key.
        // Without an answer (or while another call is in progress) keep the attempt:
        // the next request replays the same key.
        const status = (err as { statusCode?: number }).statusCode;
        if (status && status !== 409 && status !== 429) {
          const { error } = await db.from("checkout_attempts").delete().eq("id", attempt.id).is("stripe_session_id", null);
          if (!error && !isNew) continue;
        }
        throw err;
      }
      const saved = await db.from("checkout_attempts").update({ stripe_session_id: created.id })
        .eq("id", attempt.id).select("id").maybeSingle();
      if (saved.error) throw new Error("Could not record the checkout session");
      if (!saved.data) continue; // Replaced meanwhile: this link was never given out.
      if (isNew && created.url) return { url: created.url };
      sessionId = created.id;
    }

    const current = async () => {
      try {
        return await stripe.checkout.sessions.retrieve(sessionId!, { expand: ["payment_intent", "subscription"] });
      } catch (err) {
        if ((err as { code?: string }).code === "resource_missing") return null;
        throw err;
      }
    };
    let session = await current();
    if (session?.status === "open") {
      if (attempt.terms === terms && session.url) return { url: session.url };
      // The price, plan or place of purchase changed: end the old session before opening another.
      try {
        await stripe.checkout.sessions.expire(sessionId);
        session = null;
      } catch (err) {
        session = await current();
        if (session?.status === "open") throw err;
      }
    }
    // Paid, or a slower payment method still settling: wait for the webhook.
    if (session?.status === "complete" && !paymentFailed(session)) return { conflict: "confirming" };
    await drop(attempt.id);
  }
  throw new Error("Checkout attempt kept changing");
}

/** True when a completed session's payment ended without any money. */
function paymentFailed(session: Stripe.Checkout.Session): boolean {
  if (session.payment_status !== "unpaid") return false;
  const intent = session.payment_intent as Stripe.PaymentIntent | null;
  const subscription = session.subscription as Stripe.Subscription | null;
  return ["requires_payment_method", "canceled"].includes(intent?.status ?? "")
    || ["incomplete_expired", "canceled"].includes(subscription?.status ?? "");
}
