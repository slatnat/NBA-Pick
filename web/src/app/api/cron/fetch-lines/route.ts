import { dispatchWorkflow, isAuthorizedCron } from "@/lib/cron/dispatch";

export const dynamic = "force-dynamic";

// Hourly during the window NBA games can tip (see vercel.json). The collector
// asks ESPN what tips in the next 75 minutes and exits fast when nothing does,
// so off-hours calls are cheap. Re-running within an hour is harmless: each
// run is one more poll, which is how line movement is measured.
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  return dispatchWorkflow("collect.yml", { within: "75", dry_run: "false" });
}
