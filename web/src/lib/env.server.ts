import "server-only";

/**
 * Server-only secrets. The `server-only` import above makes the BUILD fail if
 * any client component imports this file, so a secret can't leak into the
 * browser bundle by accident.
 *
 * Same lazy pattern as env.ts: nothing is read or checked at import time.
 */

type ServerKey =
  | "SUPABASE_SERVICE_ROLE_KEY"
  | "STRIPE_SECRET_KEY"
  | "STRIPE_WEBHOOK_SECRET"
  | "STRIPE_PRICE_MONTHLY"
  | "STRIPE_PRICE_YEARLY";

function requireServer(name: ServerKey): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `Missing server environment variable ${name}. Set it in .env.local, or ` +
        `in Vercel → Settings → Environment Variables for this environment.`,
    );
  }
  return v;
}

export const serverEnv = {
  supabaseServiceRoleKey: () => requireServer("SUPABASE_SERVICE_ROLE_KEY"),
  stripeSecretKey: () => requireServer("STRIPE_SECRET_KEY"),
  stripeWebhookSecret: () => requireServer("STRIPE_WEBHOOK_SECRET"),
  stripePriceMonthly: () => requireServer("STRIPE_PRICE_MONTHLY"),
  stripePriceYearly: () => requireServer("STRIPE_PRICE_YEARLY"),
};

/**
 * Guard against the most expensive misconfiguration: a live Stripe key on a
 * preview deployment (real charges from a test branch) or a test key in
 * production (checkout "works" but nobody is ever billed).
 */
export function assertStripeModeMatchesEnvironment(): void {
  const key = serverEnv.stripeSecretKey();
  const isLive = key.startsWith("sk_live_") || key.startsWith("rk_live_");
  const vercelEnv = process.env.VERCEL_ENV; // 'production' | 'preview' | 'development' | undefined
  if (vercelEnv === "production" && !isLive) {
    throw new Error("Production deployment is using a Stripe TEST key.");
  }
  if (vercelEnv && vercelEnv !== "production" && isLive) {
    throw new Error(`A ${vercelEnv} deployment is using a Stripe LIVE key.`);
  }
}
