import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CommandBar } from "@/components/dashboard/command-bar";

// Per-user, per-request: never prerender or cache.
export const dynamic = "force-dynamic";

/**
 * The subscription gate. This is a convenience redirect: the real enforcement
 * is RLS in the database, so even if this check were skipped, a lapsed user's
 * queries would return zero rows.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // TODO(auth step): send to /login?next=/dashboard once the login page exists.
  if (!user) redirect("/#pricing");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email, subscription_status, current_period_end")
    .eq("id", user.id)
    .single();

  const active =
    profile &&
    (profile.subscription_status === "active" || profile.subscription_status === "trialing");
  if (!active) redirect("/#pricing");

  const name = profile.full_name || profile.email || "Member";
  const initials = name.trim().charAt(0).toUpperCase() || "M";
  const renews = profile.current_period_end
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(profile.current_period_end))
    : null;

  return (
    <>
      <CommandBar initials={initials} accountLabel={`Account: ${name}${renews ? `, renews ${renews}` : ""}`} />
      {children}
    </>
  );
}
