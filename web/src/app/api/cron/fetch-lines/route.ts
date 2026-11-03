import { dispatchWorkflow, isAuthorizedCron } from "@/lib/cron/dispatch";

export const dynamic = "force-dynamic";

// Every 15 minutes, 8 AM - 11:45 PM Central (see vercel.json). The collector
// looks ahead per sport (NBA 10 hours, NFL 7 days) and only re-polls a game
// when it is due (collector/sports.py cadence), so most calls write little.
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  return dispatchWorkflow("collect.yml", { sport: "all", within: "", kalshi_now: "false", dry_run: "false" });
}
