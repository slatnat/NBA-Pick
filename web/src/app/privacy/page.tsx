import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/marketing/sections";
import { Wordmark } from "@/components/logo";

export const metadata: Metadata = { title: "Privacy" };

// Covers the waitlist only, which is all the site collects today. Expand this
// before accounts and payments go live.
export default function PrivacyPage() {
  return (
    <>
      <header className="border-b border-ink-700/60">
        <div className="mx-auto max-w-3xl px-5 py-4 sm:px-6"><Link href="/"><Wordmark /></Link></div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-5 py-16 sm:px-6">
        <h1 className="font-display text-5xl font-extrabold uppercase">Privacy</h1>
        <p className="mt-2 text-sm text-fg-3">Last updated November 2, 2026</p>
        <div className="mt-8 flex flex-col gap-6 leading-relaxed text-fg-2">
          <section>
            <h2 className="text-lg font-bold text-fg">What we collect</h2>
            <p className="mt-2">
              Right now LineDrift collects one thing: the email address you enter to join the waitlist, along with the time
              you joined. We don&apos;t use tracking cookies or advertising pixels.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-bold text-fg">How we use it</h2>
            <p className="mt-2">
              To email you when LineDrift opens. We don&apos;t sell, rent or share your email with anyone, and we don&apos;t
              send marketing on anyone else&apos;s behalf.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-bold text-fg">Where it&apos;s stored</h2>
            <p className="mt-2">
              In our database hosted by Supabase. The website is hosted by Vercel. Neither can read the list for their own
              purposes.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-bold text-fg">Removing your email</h2>
            <p className="mt-2">
              Reply to our launch email, or use the unsubscribe link in it, and we&apos;ll delete your address from the list.
            </p>
          </section>
          <section>
            <h2 className="text-lg font-bold text-fg">Age</h2>
            <p className="mt-2">LineDrift is for people 21 and older.</p>
          </section>
          <p className="text-sm text-fg-3">
            When accounts and payments open, this page will be updated to cover them before they go live.
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
