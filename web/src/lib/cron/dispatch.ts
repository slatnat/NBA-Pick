import "server-only";
import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

/**
 * Vercel Cron is the clock. GitHub Actions is the worker.
 *
 * GitHub's own `schedule:` trigger is best-effort: on 2026-11-02 most evening
 * hours never fired and the 04:05 UTC run started 6.5 hours late. Vercel Cron
 * fires on time, so it calls these routes, and each route asks GitHub to run
 * the tested Python collector right now (workflow_dispatch starts within
 * seconds and isn't subject to the schedule queue).
 */

const REPO = "slatnat/NBA-Pick";

/** Vercel sends `Authorization: Bearer $CRON_SECRET` on every cron call. */
export function isAuthorizedCron(req: Request): boolean {
  let secret: string;
  try {
    secret = serverEnv.cronSecret();
  } catch {
    return false; // not configured: refuse rather than run open
  }
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function dispatchWorkflow(
  workflow: "collect.yml" | "grade.yml" | "ml.yml",
  inputs: Record<string, string>,
): Promise<Response> {
  let token: string;
  try {
    token = serverEnv.githubDispatchToken();
  } catch {
    return Response.json({ ok: false, error: "GITHUB_DISPATCH_TOKEN is not set" }, { status: 500 });
  }

  const res = await fetch(
    `https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "linedrift-cron",
      },
      body: JSON.stringify({ ref: "main", inputs }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (res.status === 204) {
    return Response.json({ ok: true, workflow, inputs, at: new Date().toISOString() });
  }
  // Surface GitHub's reason (bad token, wrong scope, workflow not found) in the
  // Vercel cron log without echoing anything secret.
  const detail = (await res.text()).slice(0, 300);
  console.error(`[cron] dispatch ${workflow} failed`, res.status, detail);
  return Response.json({ ok: false, workflow, status: res.status, detail }, { status: 502 });
}
