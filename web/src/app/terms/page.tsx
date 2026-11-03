import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Terms" };

// Plain-language starting terms. Have them reviewed before charging real money.
export default function TermsPage() {
  return (
    <LegalPage title="Terms" updated="November 2, 2026">
      <section>
        <h2>What LineDrift is</h2>
        <p>
          LineDrift is a subscription information service. It records NBA player prop lines before games, shows how they
          moved, and records the results afterward. It does not accept bets, hold money for wagering, or pay out prizes.
        </p>
      </section>
      <section>
        <h2>Not betting advice</h2>
        <p>
          Everything on LineDrift is for information and entertainment. Nothing on it tells you what to bet, and a past
          result is not a prediction of a future one. You are responsible for your own decisions and for following the laws
          where you live. If gambling is causing you problems, call 1-800-GAMBLER.
        </p>
      </section>
      <section>
        <h2>Who can use it</h2>
        <p>You must be 21 or older to create an account. One account per person.</p>
      </section>
      <section>
        <h2>Plans and billing</h2>
        <ul>
          <li>Free accounts cost nothing.</li>
          <li>Pro costs $9.99 per month, billed monthly by our payment processor, Stripe, until you cancel.</li>
          <li>New Pro members get one 7-day free trial. A card is required to start it. If you don&apos;t cancel before the trial ends, your card is charged and billing continues monthly.</li>
          <li>You can cancel any time from your Account page. You keep Pro until the end of the period you already paid for.</li>
          <li>Refunds are covered in our <Link href="/refunds" className="text-volt-500 hover:text-volt-300">Refund Policy</Link>.</li>
        </ul>
      </section>
      <section>
        <h2>Acceptable use</h2>
        <p>
          Your subscription is for your own use. Don&apos;t resell, republish or bulk-copy LineDrift&apos;s data, share your
          login, or scrape the site. We may suspend accounts that do.
        </p>
      </section>
      <section>
        <h2>Accuracy and availability</h2>
        <p>
          We work to record lines and results accurately, but data can be late, missing or wrong, and the service can be
          interrupted. LineDrift is provided as is, without guarantees.
        </p>
      </section>
      <section>
        <h2>Not affiliated</h2>
        <p>LineDrift is not affiliated with or endorsed by the NBA, its teams, or any sportsbook.</p>
      </section>
      <section>
        <h2>Changes</h2>
        <p>If we change these terms in a way that matters, we&apos;ll update this page and tell active members by email.</p>
      </section>
    </LegalPage>
  );
}
