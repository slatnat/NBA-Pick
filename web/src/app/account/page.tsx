import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Account" };

// Placeholder so the dashboard's account link never 404s. The Stripe step
// replaces this with plan details and a "Manage Billing" portal button.
export default function AccountPage() {
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-20">
      <h1 className="font-display text-4xl font-extrabold uppercase">Account</h1>
      <p className="mt-3 text-fg-2">Plan details and billing management arrive with the payments step.</p>
      <Link href="/dashboard" className="mt-6 inline-flex min-h-11 items-center font-semibold text-volt-500 hover:text-volt-300">
        Back to the Board
      </Link>
    </main>
  );
}
