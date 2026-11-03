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
  | "STRIPE_PRICE_YEARLY"
  | "CRON_SECRET"
  | "GITHUB_DISPATCH_TOKEN";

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
  cronSecret: () => requireServer("CRON_SECRET"),
  githubDispatchToken: () => requireServer("GITHUB_DISPATCH_TOKEN"),
};

/**
 * Guard against the expensive misconfiguration: a LIVE Stripe key on a preview
 * or local deployment, which would charge real cards from a test branch.
 *
 * A TEST key in production is allowed on purpose: we test the whole flow on
 * the real site before launch. isStripeTestMode() lets the UI label it.
 */
export function assertStripeModeMatchesEnvironment(): void {
  const vercelEnv = process.env.VERCEL_ENV; // 'production' | 'preview' | 'development' | undefined
  if (vercelEnv && vercelEnv !== "production" && !isStripeTestMode()) {
    throw new Error(`A ${vercelEnv} deployment is using a Stripe LIVE key.`);
  }
  // Launch lock: even production refuses a live key until the owner turns on
  // live billing on purpose (STRIPE_LIVE_ENABLED=true in Vercel), so a key
  // pasted into the wrong box can never charge real cards during testing.
  if (!isStripeTestMode() && process.env.STRIPE_LIVE_ENABLED !== "true") {
    throw new Error(
      "STRIPE_SECRET_KEY is a LIVE key but live billing is not enabled. Use the sk_test_/rk_test_ key, " +
        "or set STRIPE_LIVE_ENABLED=true at launch.",
    );
  }
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (key.startsWith("pk_")) {
    throw new Error("STRIPE_SECRET_KEY holds a publishable key (pk_...). It needs the secret key (sk_... or rk_...).");
  }
}

export function isStripeTestMode(): boolean {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  return !(key.startsWith("sk_live_") || key.startsWith("rk_live_"));
}
