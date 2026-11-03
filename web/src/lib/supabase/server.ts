import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";

/**
 * Supabase client for Server Components, Route Handlers and Server Actions,
 * acting as the signed-in user (their session cookie). Every query it runs is
 * subject to RLS, so a non-subscriber gets zero ledger rows.
 *
 * Server Components can't set cookies; the try/catch lets a token refresh
 * fail quietly there. proxy.ts (next step) refreshes the session on every
 * request so it never goes stale in the first place.
 */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: ignore, proxy.ts handles refresh.
        }
      },
    },
  });
}
