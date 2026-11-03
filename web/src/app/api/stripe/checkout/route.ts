import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env.server";
import { publicEnv } from "@/lib/env";
import { stripe, TRIAL_DAYS } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** POST from the account page's "Start free trial" / "Upgrade" button. */
export async function POST(request: NextRequest) {
  const origin = publicEnv.siteUrl();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/account", origin), { status: 303 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("stripe_customer_id, subscription_status, trial_used, email, full_name")
    .eq("id", user.id)
    .single();

  if (profile?.subscription_status === "active" || profile?.subscription_status === "trialing") {
    return NextResponse.redirect(new URL("/account", origin), { status: 303 });
  }

  try {
    // Reuse the member's Stripe customer so one person never has two -- but
    // only if it exists under the current key. Switching between test and live
    // keys leaves an ID from the other mode behind ("No such customer").
    let customerId = profile?.stripe_customer_id ?? null;
    if (customerId && !(await customerUsable(customerId))) customerId = null;
    if (!customerId) {
      const customer = await stripe().customers.create({
        email: user.email ?? profile?.email ?? undefined,
        name: profile?.full_name ?? undefined,
        metadata: { user_id: user.id },
      });
      customerId = customer.id;
      const { error } = await adminClient().from("profiles").update({ stripe_customer_id: customerId }).eq("id", user.id);
      if (error) throw new Error(`could not save customer id: ${error.message}`);
    }

    const offerTrial = !profile?.trial_used;
    const session = await stripe().checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: serverEnv.stripePriceMonthly(), quantity: 1 }],
      payment_method_collection: "always",
      subscription_data: {
        metadata: { user_id: user.id },
        ...(offerTrial
          ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: "cancel" } } }
          : {}),
      },
      allow_promotion_codes: true,
      success_url: `${origin}/account?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/account?checkout=cancel`,
    });

    if (!session.url) throw new Error("Stripe returned no checkout URL");
    return NextResponse.redirect(session.url, { status: 303 });
  } catch (e) {
    console.error("checkout failed", e);
    return NextResponse.redirect(new URL("/account?checkout=error", origin), { status: 303 });
  }
}

async function customerUsable(id: string): Promise<boolean> {
  try {
    const c = await stripe().customers.retrieve(id);
    return !("deleted" in c && c.deleted);
  } catch (e) {
    if ((e as { code?: string }).code === "resource_missing") return false;
    throw e;
  }
}
