"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/**
 * Keeps a server-rendered board live without rebuilding it for nothing.
 * Every `seconds` (while the tab is visible) it asks /api/board-version, a
 * cached ~1 ms fingerprint of the newest line, Kalshi quote and result, and
 * re-renders the page only when that fingerprint changed. Lines move every
 * 15 minutes at most, so most polls cost nothing and the page never jumps.
 * Coming back to the tab checks once immediately.
 */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const seen = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let busy = false;

    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch("/api/board-version", { cache: "no-store" });
        if (!res.ok) return;
        const { v } = (await res.json()) as { v: string | null };
        if (!v) return;
        if (seen.current && v !== seen.current) startTransition(() => router.refresh());
        seen.current = v;
      } catch {
        // offline or blocked: try again next tick
      } finally {
        busy = false;
      }
    };
    const stop = () => timer && clearInterval(timer);
    const start = () => {
      stop();
      timer = setInterval(check, seconds * 1000);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        check();
        start();
      } else stop();
    };

    check();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router, seconds]);

  return null;
}
