import { redirect } from "next/navigation";
import { getMembership } from "@/lib/membership";
import { CommandBar } from "@/components/dashboard/command-bar";

// Per-user, per-request: never prerender or cache.
export const dynamic = "force-dynamic";

/** Any signed-in member gets in. What they SEE depends on Free vs Pro. */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const m = await getMembership();
  if (!m) redirect("/login?next=/dashboard");

  const initials = m.name.trim().charAt(0).toUpperCase() || "M";
  return (
    <>
      <CommandBar initials={initials} accountLabel={`Account: ${m.name}, ${m.pro ? "Pro" : "Free"} plan`} pro={m.pro} />
      {children}
    </>
  );
}
