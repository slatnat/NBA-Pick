import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/shell";
import { LoginForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Log In" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const raw = sp.next ?? "/dashboard";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";

  return (
    <AuthShell>
      <div className="mx-auto w-full max-w-[420px]">
        <h1 className="font-display text-[44px] font-extrabold uppercase leading-none">Welcome back</h1>
        <p className="mt-2 text-fg-2">Tonight&apos;s board is waiting.</p>
        {sp.error === "link" && (
          <p role="alert" className="mt-4 rounded-lg border border-under/40 bg-under/10 px-3 py-2.5 text-sm text-fg">
            That sign-in link expired or was already used. Log in below or request a new link.
          </p>
        )}
        <div className="mt-6 rounded-[18px] border border-ink-700 bg-ink-850 p-7">
          <LoginForm next={next} />
        </div>
        <p className="mt-5 text-center text-sm text-fg-2">
          New to LineDrift? <Link href="/signup" className="font-semibold text-volt-500 hover:text-volt-300">Create a Free Account</Link>
        </p>
      </div>
    </AuthShell>
  );
}
