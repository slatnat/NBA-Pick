import "server-only";
import Stripe from "stripe";
import { assertStripeModeMatchesEnvironment, serverEnv } from "@/lib/env.server";

let client: Stripe | null = null;

/**
 * Created on first use, not at import: the build imports route files, and a
 * missing key must not fail the build. No apiVersion is pinned, so the SDK
 * uses the version its own types were written for.
 */
export function stripe(): Stripe {
  if (!client) {
    assertStripeModeMatchesEnvironment();
    client = new Stripe(serverEnv.stripeSecretKey(), { appInfo: { name: "LineDrift" } });
  }
  return client;
}

export const TRIAL_DAYS = 7;
