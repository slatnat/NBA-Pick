import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="November 2, 2026">
      <section>
        <h2>What we collect</h2>
        <ul>
          <li><strong className="text-fg">Waitlist:</strong> your email address and when you joined.</li>
          <li><strong className="text-fg">Accounts:</strong> your name, email, and a login cookie that keeps you signed in. Your password is stored hashed by our login provider; we can&apos;t see it.</li>
          <li><strong className="text-fg">Pro members:</strong> your plan, its status and renewal date. Card details go straight to Stripe, our payment processor. LineDrift never sees or stores your card number.</li>
        </ul>
        <p>We don&apos;t use advertising cookies or tracking pixels.</p>
      </section>
      <section>
        <h2>How we use it</h2>
        <p>
          To run your account, bill your subscription, and email you about LineDrift (launch news, receipts, trial
          reminders). We don&apos;t sell, rent or share your information for anyone else&apos;s marketing.
        </p>
      </section>
      <section>
        <h2>Who handles it for us</h2>
        <ul>
          <li>Supabase: database and logins</li>
          <li>Vercel: website hosting</li>
          <li>Stripe: payments</li>
        </ul>
      </section>
      <section>
        <h2>Deleting your data</h2>
        <p>
          Reply to any email from us asking to delete your account or waitlist entry and we&apos;ll remove it. Stripe keeps
          payment records it&apos;s legally required to keep.
        </p>
      </section>
      <section>
        <h2>Age</h2>
        <p>LineDrift is for people 21 and older. We don&apos;t knowingly collect information from anyone younger.</p>
      </section>
    </LegalPage>
  );
}
