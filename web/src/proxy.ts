import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Runs before every page request (Next 16's replacement for middleware.ts).
 * Its only job: keep the Supabase login cookie fresh, so a signed-in member
 * doesn't get logged out mid-session. Access control lives in the dashboard
 * layout and, ultimately, in the database's RLS.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response = NextResponse.next({ request });
  if (!url || !key) return response; // never break the site over a missing env var

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(toSet) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getUser() validates the token with Supabase and refreshes it if needed.
  await supabase.auth.getUser();
  return response;
}

export const config = {
  // Skip static files, images, the Stripe webhook and cron calls (no session).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/stripe/webhook|api/cron|api/board-version|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2?)$).*)"],
};
