"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/logo";
import { useUrlState } from "./use-url-state";

/** Top bar: brand, Today / History toggle, player search, account. */
export function CommandBar({ initials, accountLabel, pro }: { initials: string; accountLabel: string; pro: boolean }) {
  const { params, set } = useUrlState();
  const pathname = usePathname();
  const onEdges = pathname.startsWith("/dashboard/edges");
  const mode = params.get("mode") === "history" ? "history" : "today";
  const sport = params.get("sport")?.toUpperCase() === "NFL" ? "NFL" : "NBA";
  const [q, setQ] = useState(params.get("q") ?? "");

  // Debounce search so typing doesn't fire a server render per keystroke.
  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => set({ q: q.trim() || null }), 250);
    return () => clearTimeout(t);
  }, [q, params, set]);

  return (
    <header className="border-b border-ink-700/60 bg-ink-900">
      <nav aria-label="Main" className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 sm:px-6">
        <Link href="/" translate="no" className="flex items-center gap-2.5 text-fg">
          <LogoMark />
          <span className="font-display text-2xl font-extrabold uppercase tracking-wide">LineDrift</span>
        </Link>

        <div role="group" aria-label="Sport" className="inline-flex gap-1 rounded-[11px] border border-ink-600 bg-ink-850 p-1">
          {/* switching sport drops sport-specific filters (prop, team) */}
          <SportSeg on={sport === "NBA"} onClick={() => set({ sport: "NBA", prop: null, team: null, date: null })}>
            <span aria-hidden="true">🏀</span> NBA
          </SportSeg>
          <SportSeg on={sport === "NFL"} onClick={() => set({ sport: "NFL", prop: null, team: null, date: null })}>
            <span aria-hidden="true">🏈</span> NFL
          </SportSeg>
        </div>

        <div role="group" aria-label="View" className="mr-auto inline-flex gap-1 rounded-[11px] border border-ink-700 bg-ink-850 p-1">
          <NavSeg on={!onEdges && mode === "today"} href={`/dashboard${sport === "NFL" ? "?sport=NFL" : ""}`}>Today&apos;s Games</NavSeg>
          <NavSeg on={!onEdges && mode === "history"} href="/dashboard?mode=history">History Tracker</NavSeg>
          <NavSeg on={onEdges} href={`/dashboard/edges${sport === "NFL" ? "?sport=NFL" : ""}`}>Edge Finder</NavSeg>
        </div>

        <div className="relative min-w-0 flex-[0_1_280px]">
          <label htmlFor="player-search" className="sr-only">Search players</label>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" className="pointer-events-none absolute left-3 top-3.5">
            <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.6" className="text-fg-3" />
            <path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-fg-3" />
          </svg>
          <input
            id="player-search"
            name="q"
            type="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search a player…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-h-11 w-full rounded-[10px] border border-ink-700 bg-ink-850 pl-9 pr-3 text-[15px] text-fg placeholder:text-fg-3 hover:border-ink-600"
          />
        </div>

        {!pro && (
          <Link
            href="/account?upgrade=1"
            className="inline-flex min-h-11 items-center rounded-[10px] bg-volt-500 px-4 text-sm font-extrabold text-ink-950 hover:bg-volt-400"
          >
            Upgrade to Pro
          </Link>
        )}
        <Link
          href="/account"
          aria-label={accountLabel}
          className="flex size-11 items-center justify-center rounded-full border border-ink-600 bg-ink-800 font-bold text-fg hover:border-ink-500"
        >
          {initials}
        </Link>
      </nav>
    </header>
  );
}

function NavSeg({ on, href, children }: { on: boolean; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-10 items-center rounded-lg px-3.5 text-sm transition-colors ${
        on ? "bg-fg font-bold text-ink-950" : "font-semibold text-fg-2 hover:text-fg"
      }`}
    >
      {children}
    </Link>
  );
}

function SportSeg({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-10 rounded-lg px-4 font-display text-base font-extrabold uppercase tracking-wide transition-colors ${
        on ? "bg-volt-500 text-ink-950" : "text-fg-2 hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}
