import Link from "next/link";
import { Wordmark } from "@/components/logo";

export function AuthShell({ children, aside, topRight }: { children: React.ReactNode; aside?: React.ReactNode; topRight?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[radial-gradient(1100px_520px_at_30%_-10%,#10261d_0%,var(--color-ink-950)_60%)]">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-5 py-4 sm:px-6">
        <Link href="/"><Wordmark /></Link>
        {topRight}
      </header>
      <main id="main" className="mx-auto flex max-w-[1120px] flex-wrap items-start gap-7 px-5 pb-20 pt-8 sm:px-6">
        <section className="min-w-0 flex-[1_1_420px]">{children}</section>
        {aside}
      </main>
    </div>
  );
}
