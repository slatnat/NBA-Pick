import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** POST from "Manage Billing": Stripe's own page to cancel, update card, see invoices. */
export async function POST() {
  const origin = publicEnv.siteUrl();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/account", origin), { status: 303 });

  const { data: profile } = await supabase.from("profiles").select("stripe_customer_id").eq("id", user.id).single();
  if (!profile?.stripe_customer_id) return NextResponse.redirect(new URL("/account", origin), { status: 303 });

  try {
    const session = await stripe().billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      return_url: `${origin}/account`,
    });
    return NextResponse.redirect(session.url, { status: 303 });
  } catch (e) {
    console.error("portal failed", e);
    return NextResponse.redirect(new URL("/account?portal=error", origin), { status: 303 });
  }
}
