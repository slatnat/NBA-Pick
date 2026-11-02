/**
 * Public environment variables — safe in browser and server code.
 *
 * Two rules this file exists to enforce:
 *
 * 1. Each NEXT_PUBLIC_ var is read with its full literal name
 *    (process.env.NEXT_PUBLIC_SUPABASE_URL). Next.js finds those literal
 *    strings at build time and replaces them with the value. A dynamic lookup
 *    like process.env[name] is NOT replaced, and comes back undefined in the
 *    browser.
 *
 * 2. Nothing throws when this module is imported. Vercel's build imports
 *    route modules to "collect page data"; a top-level throw for a missing
 *    variable kills the whole build. Values are checked when a function asks
 *    for them, so a missing var fails the one request that needs it, with a
 *    message naming the variable.
 */

const PUBLIC = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
} as const;

type PublicKey = keyof typeof PUBLIC;

function requirePublic(name: PublicKey): string {
  const v = PUBLIC[name];
  if (!v) {
    throw new Error(
      `Missing environment variable ${name}. Set it in .env.local, or in ` +
        `Vercel → Settings → Environment Variables, then redeploy ` +
        `(public variables are baked in at build time).`,
    );
  }
  return v;
}

export const publicEnv = {
  supabaseUrl: () => requirePublic("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => requirePublic("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  /** Canonical origin with no trailing slash. Falls back to Vercel's own URL. */
  siteUrl: (): string => {
    const explicit = PUBLIC.NEXT_PUBLIC_SITE_URL;
    if (explicit) return explicit.replace(/\/+$/, "");
    const vercel = process.env.VERCEL_URL; // server-side only, set by Vercel
    if (vercel) return `https://${vercel}`;
    return "http://localhost:3000";
  },
};
