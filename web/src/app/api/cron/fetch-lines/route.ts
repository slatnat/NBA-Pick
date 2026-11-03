import { dispatchWorkflow, isAuthorizedCron } from "@/lib/cron/dispatch";

export const dynamic = "force-dynamic";

// Every 15 minutes, 8 AM - 11:45 PM Central (see vercel.json). The collector
// looks at every game tipping in the next 600 minutes but only re-polls a game
// when it is due: hourly when tip is 3+ hours away, every 30 minutes inside 3
// hours, every 15 minutes in the final hour (collector/schedule.py CADENCE).
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  return dispatchWorkflow("collect.yml", { within: "600", dry_run: "false" });
}
