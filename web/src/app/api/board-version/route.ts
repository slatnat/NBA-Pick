import { NextResponse } from "next/server";
import { publicClient } from "@/lib/supabase/public";

export const dynamic = "force-dynamic";

/**
 * A fingerprint of the newest line, Kalshi quote and graded result. Open
 * pages poll this and re-render only when it changes. Cached at Vercel's edge
 * for 20 s, so every open tab together costs about three database hits a
 * minute.
 */
export async function GET() {
  const { data, error } = await publicClient().rpc("board_version");
  if (error) return NextResponse.json({ v: null }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(
    { v: data as string },
    { headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=40" } },
  );
}
