import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Membership = {
  userId: string;
  email: string | null;
  name: string;
  pro: boolean;
  status: string;
  trialing: boolean;
  trialUsed: boolean;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasCustomer: boolean;
};

/**
 * The signed-in member and their plan, or null if logged out. Cached per
 * request so the layout and page share one database read.
 *
 * "pro" here only decides what the PAGE shows. What the database returns is
 * decided separately by RLS (has_active_subscription), using the same rule.
 */
export const getMembership = cache(async (): Promise<Membership | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: p } = await supabase
    .from("profiles")
    .select("full_name, email, subscription_status, current_period_end, cancel_at_period_end, trial_used, stripe_customer_id")
    .eq("id", user.id)
    .single();

  const status = p?.subscription_status ?? "inactive";
  const periodEnd = p?.current_period_end ?? null;
  const inPeriod = !periodEnd || new Date(periodEnd).getTime() + 2 * 86_400_000 > Date.now();
  return {
    userId: user.id,
    email: user.email ?? p?.email ?? null,
    name: p?.full_name || user.email || "Member",
    pro: (status === "active" || status === "trialing") && inPeriod,
    status,
    trialing: status === "trialing",
    trialUsed: !!p?.trial_used,
    periodEnd,
    cancelAtPeriodEnd: !!p?.cancel_at_period_end,
    hasCustomer: !!p?.stripe_customer_id,
  };
});
