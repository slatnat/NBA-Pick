"use client";

import Link from "next/link";
import { useActionState } from "react";
import { sendMagicLink, signIn, signUp, type AuthState } from "@/app/actions/auth";

const input =
  "min-h-12 w-full rounded-[10px] border border-ink-600 bg-ink-950 px-3 text-[15px] text-fg placeholder:text-fg-3 hover:border-ink-500";
const label = "text-[13px] font-semibold text-fg-2";
const primary =
  "flex min-h-[52px] w-full items-center justify-center rounded-[10px] bg-volt-500 text-base font-extrabold text-ink-950 transition-[background-color,box-shadow] hover:bg-volt-400 hover:shadow-[0_0_0_4px_rgb(61_245_160/0.18)] disabled:opacity-70";

function CheckEmail({ email }: { email: string }) {
  return (
    <div role="status" className="rounded-xl border border-volt-900 bg-volt-950 p-5">
      <p className="font-bold text-fg">Check your email</p>
      <p className="mt-1.5 text-sm leading-relaxed text-fg-2">
        We sent a link to <strong className="text-fg">{email}</strong>. Open it on this device to finish signing in. It can
        take a minute, and check spam if you don&apos;t see it.
      </p>
    </div>
  );
}

function ErrorLine({ state }: { state: AuthState }) {
  return (
    <p aria-live="polite" className="min-h-0 text-sm text-under">
      {state.status === "error" ? state.message : ""}
    </p>
  );
}

export function SignupForm({ next, pro }: { next: string; pro: boolean }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signUp, { status: "idle" });
  if (state.status === "check-email") return <CheckEmail email={state.email} />;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="name" className={label}>Name</label>
        <input id="name" name="name" autoComplete="name" placeholder="Your name…" className={input} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className={label}>Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" spellCheck={false} placeholder="you@example.com" className={input} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className={label}>Password</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" aria-describedby="pw-hint" className={input} />
        <span id="pw-hint" className="text-xs text-fg-3">At least 8 characters.</span>
      </div>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed text-fg-2">
        <input type="checkbox" name="age" className="mt-0.5 size-5 flex-none accent-volt-500" />
        <span>
          I&apos;m 21 or older and agree to the <Link href="/terms" className="text-volt-500 hover:text-volt-300">Terms</Link> and{" "}
          <Link href="/privacy" className="text-volt-500 hover:text-volt-300">Privacy Policy</Link>.
        </span>
      </label>
      <ErrorLine state={state} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Creating account…" : pro ? "Create Account & Continue" : "Create Free Account"}
      </button>
      {pro && <p className="text-center text-xs text-fg-3">Next step: add a card on Stripe&apos;s secure page. $0 today.</p>}
    </form>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signIn, { status: "idle" });
  const [linkState, linkAction, linkPending] = useActionState<AuthState, FormData>(sendMagicLink, { status: "idle" });
  if (linkState.status === "check-email") return <CheckEmail email={linkState.email} />;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className={label}>Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" spellCheck={false} placeholder="you@example.com" className={input} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className={label}>Password</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" className={input} />
      </div>
      <ErrorLine state={state.status === "error" ? state : linkState} />
      <button type="submit" disabled={pending} className={primary}>{pending ? "Logging in…" : "Log In"}</button>
      <div className="flex items-center gap-3 text-xs text-fg-3">
        <span className="h-px flex-1 bg-ink-700" />or<span className="h-px flex-1 bg-ink-700" />
      </div>
      <button
        type="submit"
        formAction={linkAction}
        disabled={linkPending}
        className="min-h-[52px] rounded-[10px] border border-ink-600 bg-ink-850 font-semibold text-fg transition-colors hover:border-ink-500 hover:bg-ink-800"
      >
        {linkPending ? "Sending…" : "Email Me a Sign-In Link"}
      </button>
    </form>
  );
}
