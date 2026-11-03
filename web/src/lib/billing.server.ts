import "server-only";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Subscription -> profiles row. Called by the Stripe webhook, and by the
 * account page the moment a member returns from checkout (so nobody waits on
 * webhook delivery to see Pro).
 */
export function idOf(ref: string | { id: string }): string {
  return typeof ref === "string" ? ref : ref.id;
}

const KNOWN = new Set(["trialing", "active", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]);

export async function syncSubscription(sub: Stripe.Subscription, userHint?: string) {
  const db = adminClient();
  const customerId = idOf(sub.customer);
  const item = sub.items.data[0];
  // Newer Stripe API versions report the billing period on the item.
  const periodEnd =
    (item as Stripe.SubscriptionItem & { current_period_end?: number })?.current_period_end ??
    (sub as Stripe.Subscription & { current_period_end?: number }).current_period_end ??
    null;

  const row = {
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    subscription_status: KNOWN.has(sub.status) ? sub.status : "inactive",
    price_id: item?.price.id ?? null,
    plan_interval: item?.price.recurring?.interval === "year" ? "year" : "month",
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: sub.cancel_at_period_end,
    trial_used: true,
  };

  // Find the member by customer id; fall back to the user id we stamped on
  // the checkout session and the subscription.
  const userId = userHint ?? sub.metadata?.user_id;
  let { data, error } = await db.from("profiles").update(row).eq("stripe_customer_id", customerId).select("id");
  if (!error && (!data || data.length === 0) && userId) {
    ({ data, error } = await db.from("profiles").update(row).eq("id", userId).select("id"));
  }
  if (error) throw new Error(`profile update failed: ${error.message}`);
  if (!data || data.length === 0) throw new Error(`no profile for customer ${customerId}`);
}

/**
 * Upgrade on return from Checkout. Only trusts a session that is complete AND
 * belongs to the signed-in user (client_reference_id), so a session id copied
 * from someone else's URL can't upgrade the wrong account.
 */
export async function syncFromCheckoutSession(sessionId: string, userId: string): Promise<boolean> {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return false;
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  if (session.client_reference_id !== userId || session.status !== "complete" || !session.subscription) return false;
  const sub = await stripe().subscriptions.retrieve(idOf(session.subscription));
  await syncSubscription(sub, userId);
  return true;
}
