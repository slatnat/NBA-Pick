import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getMembership } from "@/lib/membership";
import { isStripeTestMode } from "@/lib/env.server";
import { syncFromCheckoutSession } from "@/lib/billing.server";
import { createClient } from "@/lib/supabase/server";
import { Wordmark } from "@/components/logo";
import { ProTag } from "@/components/dashboard/primitives";

export const metadata: Metadata = { title: "Account", robots: { index: false } };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;

  // Back from Stripe Checkout: confirm with Stripe directly and upgrade now,
  // instead of waiting for the webhook. Runs before getMembership() so the
  // page renders the new plan.
  let synced = false;
  if (sp.checkout === "success" && sp.session_id) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      try {
        synced = await syncFromCheckoutSession(sp.session_id, user.id);
      } catch (e) {
        console.error("checkout return sync failed", e); // webhook will still catch up
      }
    }
  }

  const m = await getMembership();
  if (!m) redirect("/login?next=/account");
  const testMode = isStripeTestMode();
  const until = m.periodEnd ? dateFmt.format(new Date(m.periodEnd)) : null;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-ink-700/60 bg-ink-900">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
          <Link href="/dashboard"><Wordmark /></Link>
          <form action="/auth/signout" method="post">
            <button type="submit" className="min-h-11 rounded-[10px] px-3 text-sm font-semibold text-fg-2 hover:bg-ink-800 hover:text-fg">Log Out</button>
          </form>
        </div>
      </header>

      <main id="main" className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-12 sm:px-6">
        {testMode && (
          <p className="rounded-lg border border-caution/40 bg-caution/10 px-4 py-3 text-sm text-fg">
            <strong>Test mode.</strong> Payments use Stripe&apos;s test system, so no real card is charged. Use card
            4242 4242 4242 4242, any future date and any CVC.
          </p>
        )}
        {sp.checkout === "success" && (
          <p role="status" className="rounded-lg border border-volt-900 bg-volt-950 px-4 py-3 text-sm text-fg">
            {synced || m.pro ? (
              <>
                <strong>You&apos;re Pro.</strong> Everything on the dashboard is unlocked.{" "}
                <Link href="/dashboard" className="font-bold text-volt-500 hover:text-volt-300">Open the dashboard</Link>
              </>
            ) : (
              "You're in. Stripe is still confirming your payment; refresh in a few seconds."
            )}
          </p>
        )}
        {(sp.checkout === "error" || sp.portal === "error") && (
          <p role="alert" className="rounded-lg border border-under/40 bg-under/10 px-4 py-3 text-sm text-fg">
            Something went wrong reaching our payment provider. You weren&apos;t charged. Try again in a minute.
          </p>
        )}

        <div>
          <h1 className="font-display text-5xl font-extrabold uppercase">Account</h1>
          <p className="mt-2 text-fg-2">{m.name}{m.email && m.email !== m.name ? ` · ${m.email}` : ""}</p>
        </div>

        <section aria-labelledby="plan" className="rounded-[18px] border border-ink-700 bg-ink-850 p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="plan" className="text-xl font-bold">
              {m.pro ? (m.trialing ? "Pro · free trial" : "Pro") : "Free"}
            </h2>
            {m.pro ? <span className="rounded-md bg-volt-500 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-ink-950">Active</span> : <ProTag />}
          </div>

          {m.pro ? (
            <>
              <p className="mt-3 leading-relaxed text-fg-2">
                {m.cancelAtPeriodEnd
                  ? `Cancelled. You keep Pro until ${until}, then you're moved to Free. Nothing more will be charged.`
                  : m.trialing
                    ? `Your free trial ends ${until}. After that it's $9.99/month unless you cancel before then.`
                    : `$9.99/month. Renews ${until}.`}
              </p>
              <form action="/api/stripe/portal" method="post" className="mt-6">
                <button type="submit" className="min-h-12 rounded-[10px] border border-ink-600 px-5 font-semibold hover:border-ink-500 hover:bg-ink-800">
                  Manage Billing or Cancel
                </button>
              </form>
            </>
          ) : (
            <>
              <p className="mt-3 leading-relaxed text-fg-2">
                You see every line and how it moved. Pro adds the fair no-vig price, book odds, the full Hot Seat, every Heat
                Check streak and the season&apos;s history.
              </p>
              <form action="/api/stripe/checkout" method="post" className="mt-6 flex flex-col gap-2.5">
                <button
                  type="submit"
                  autoFocus={sp.upgrade === "1"}
                  className="min-h-[52px] rounded-[10px] bg-volt-500 px-6 font-extrabold text-ink-950 hover:bg-volt-400 sm:self-start"
                >
                  {m.trialUsed ? "Upgrade to Pro · $9.99/month" : "Start My 7-Day Free Trial"}
                </button>
                <p className="text-[13px] text-fg-3">
                  {m.trialUsed
                    ? "You've already used your free trial, so billing starts today. Cancel any time."
                    : "$0 today. Card required. We email you before the trial ends, and you can cancel in two clicks."}
                </p>
              </form>
              {m.hasCustomer && (
                <form action="/api/stripe/portal" method="post" className="mt-4">
                  <button type="submit" className="text-sm font-semibold text-fg-2 underline decoration-ink-500 underline-offset-2 hover:text-fg">
                    View past invoices
                  </button>
                </form>
              )}
            </>
          )}
        </section>

        <Link href="/dashboard" className="self-start text-sm font-semibold text-volt-500 hover:text-volt-300">← Back to the Board</Link>
      </main>
    </div>
  );
}
