import { dispatchWorkflow, isAuthorizedCron } from "@/lib/cron/dispatch";

export const dynamic = "force-dynamic";

// Once a day, after every West Coast game from last night is final.
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  return dispatchWorkflow("grade.yml", { sport: "all", days_back: "1", dry_run: "false" });
}
