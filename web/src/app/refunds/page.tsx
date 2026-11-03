import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Refund Policy" };

export default function RefundsPage() {
  return (
    <LegalPage title="Refund Policy" updated="November 2, 2026">
      <section>
        <h2>Free trial</h2>
        <p>Your 7-day Pro trial costs $0. Cancel any time before it ends and you&apos;re never charged.</p>
      </section>
      <section>
        <h2>Cancelling</h2>
        <p>
          Cancel any time from your Account page with &ldquo;Manage Billing or Cancel.&rdquo; You won&apos;t be charged again,
          and you keep Pro until the end of the month you already paid for.
        </p>
      </section>
      <section>
        <h2>Refunds</h2>
        <p>
          Monthly payments aren&apos;t refunded for partial months. If you were charged by mistake, for example the trial
          converted when you meant to cancel, or you were charged twice, reply to your receipt email within 14 days and
          we&apos;ll refund it.
        </p>
      </section>
    </LegalPage>
  );
}
