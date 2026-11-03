import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { serverEnv } from "@/lib/env.server";
import { adminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Stripe → database. The ONLY place subscription status is written.
 *
 * 1. Verify the signature, so nobody can fake a "paid" event.
 * 2. Record the event id first; a duplicate (Stripe retries) is a no-op 200.
 * 3. Re-read the subscription from Stripe rather than trusting the event body,
 *    so events arriving out of order can't leave a stale status behind.
 * 4. If anything fails, forget the event id and return 500 so Stripe retries.
 */
export async function POST(request: NextRequest) {
  const body = await request.text(); // raw body: required for signature checks
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new NextResponse("missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, signature, serverEnv.stripeWebhookSecret());
  } catch (e) {
    console.error("webhook signature check failed", e);
    return new NextResponse("bad signature", { status: 400 });
  }

  const db = adminClient();
  const { error: seen } = await db.from("stripe_events").insert({ id: event.id, type: event.type });
  if (seen) {
    if (seen.code === "23505") return NextResponse.json({ received: true, duplicate: true });
    console.error("could not record event", seen);
    return new NextResponse("db error", { status: 500 });
  }

  try {
    const subId = subscriptionIdFor(event);
    if (subId) {
      const sub = await stripe().subscriptions.retrieve(subId);
      const userHint =
        event.type === "checkout.session.completed"
          ? ((event.data.object as Stripe.Checkout.Session).client_reference_id ?? undefined)
          : undefined;
      await syncSubscription(sub, userHint);
    }
    return NextResponse.json({ received: true });
  } catch (e) {
    console.error(`webhook ${event.type} failed`, e);
    await db.from("stripe_events").delete().eq("id", event.id);
    return new NextResponse("processing failed", { status: 500 });
  }
}

function subscriptionIdFor(event: Stripe.Event): string | null {
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object as Stripe.Checkout.Session;
      return s.mode === "subscription" && s.subscription ? idOf(s.subscription) : null;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return (event.data.object as Stripe.Subscription).id;
    case "invoice.paid": {
      const inv = event.data.object as Stripe.Invoice & {
        subscription?: string | Stripe.Subscription | null;
        parent?: { subscription_details?: { subscription?: string | Stripe.Subscription | null } | null } | null;
      };
      const ref = inv.parent?.subscription_details?.subscription ?? inv.subscription ?? null;
      return ref ? idOf(ref) : null;
    }
    default:
      return null;
  }
}

function idOf(ref: string | { id: string }): string {
  return typeof ref === "string" ? ref : ref.id;
}

const KNOWN = new Set(["trialing", "active", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]);

async function syncSubscription(sub: Stripe.Subscription, userHint?: string) {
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
