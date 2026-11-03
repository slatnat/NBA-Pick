import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/shell";
import { SignupForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Sign Up" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const pro = sp.plan === "pro";
  // Pro sign-ups land on the account page with the trial button ready.
  const next = pro ? "/account?upgrade=1" : "/dashboard";

  const now = new Date();
  const plus = (d: number) => new Date(now.getTime() + d * 86_400_000);
  const fmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });

  return (
    <AuthShell
      topRight={<p className="text-sm text-fg-2">Already a member? <Link href="/login" className="font-semibold text-volt-500 hover:text-volt-300">Log In</Link></p>}
      aside={
        pro ? (
          <aside aria-labelledby="trial" className="flex min-w-0 flex-[1_1_320px] flex-col gap-5 rounded-[18px] border border-ink-700 bg-ink-850 p-7">
            <h2 id="trial" className="text-lg font-bold">Your Pro trial</h2>
            <dl className="overflow-hidden rounded-xl border border-ink-700">
              <div className="flex justify-between bg-volt-950 px-4 py-3.5"><dt className="font-semibold">Due today</dt><dd className="font-mono font-bold text-volt-500">$0.00</dd></div>
              
              <div className="flex justify-between border-t border-ink-700 px-4 py-3.5"><dt className="text-fg-2">Trial ends</dt><dd className="font-mono">{fmt.format(plus(7))}</dd></div>
              <div className="flex justify-between border-t border-ink-700 px-4 py-3.5"><dt className="text-fg-2">Then</dt><dd className="font-mono">$9.99 / month</dd></div>
            </dl>
            <p className="text-sm leading-relaxed text-fg-2">We email you before the trial ends. Cancel before then and you&apos;re never charged. One trial per person.</p>
          </aside>
        ) : undefined
      }
    >
      <h1 className="font-display text-[clamp(44px,7vw,58px)] font-extrabold uppercase leading-[0.95]">
        {pro ? "Start your free week" : "Create your free account"}
      </h1>
      <p className="mt-3 text-[17px] text-fg-2">
        {pro ? "Full Pro access tonight. Nothing to pay for 7 days." : "Every line and how it moved, free. Upgrade to Pro any time."}
      </p>
      <div className="mt-7 max-w-[480px] rounded-[18px] border border-ink-700 bg-ink-850 p-7">
        <SignupForm next={next} pro={pro} />
      </div>
    </AuthShell>
  );
}
