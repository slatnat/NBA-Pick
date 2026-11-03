import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { serverEnv } from "@/lib/env.server";
import { adminClient } from "@/lib/supabase/admin";
import { idOf, syncSubscription } from "@/lib/billing.server";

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

