"use client";

import { useActionState } from "react";
import { joinWaitlist, type WaitlistState } from "@/app/actions/waitlist";

export function WaitlistForm({ source = "landing" }: { source?: string }) {
  const [state, action, pending] = useActionState<WaitlistState, FormData>(joinWaitlist, { status: "idle" });

  if (state.status === "ok") {
    return (
      <p role="status" className="rounded-xl border border-volt-900 bg-volt-950 px-4 py-4 font-semibold text-fg">
        {state.message}
      </p>
    );
  }

  return (
    <form action={action} className="flex w-full max-w-lg flex-col gap-3 sm:flex-row" noValidate>
      <input type="hidden" name="source" value={source} />
      <label htmlFor={`wl-${source}`} className="sr-only">Email address</label>
      <input
        id={`wl-${source}`}
        name="email"
        type="email"
        required
        autoComplete="email"
        spellCheck={false}
        placeholder="you@example.com"
        aria-describedby={state.status === "error" ? `wl-${source}-err` : undefined}
        aria-invalid={state.status === "error"}
        className="min-h-13 flex-1 rounded-[10px] border border-ink-600 bg-ink-950 px-4 text-base text-fg placeholder:text-fg-3 hover:border-ink-500"
      />
      <button
        type="submit"
        disabled={pending}
        className="min-h-13 rounded-[10px] bg-volt-500 px-6 font-extrabold text-ink-950 transition-[background-color,box-shadow] hover:bg-volt-400 hover:shadow-[0_0_0_4px_rgb(61_245_160/0.18)] disabled:opacity-70"
      >
        {pending ? "Joining…" : "Join the Waitlist"}
      </button>
      {state.status === "error" && (
        <p id={`wl-${source}-err`} role="alert" className="text-sm text-under sm:basis-full">
          {state.message}
        </p>
      )}
    </form>
  );
}
