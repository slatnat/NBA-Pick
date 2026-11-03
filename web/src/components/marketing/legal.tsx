import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { SiteFooter } from "./sections";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <>
      <header className="border-b border-ink-700/60">
        <div className="mx-auto max-w-3xl px-5 py-4 sm:px-6"><Link href="/"><Wordmark /></Link></div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-5 py-16 sm:px-6">
        <h1 className="font-display text-5xl font-extrabold uppercase">{title}</h1>
        <p className="mt-2 text-sm text-fg-3">Last updated {updated}</p>
        <div className="mt-8 flex flex-col gap-6 leading-relaxed text-fg-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-fg [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
          {children}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
