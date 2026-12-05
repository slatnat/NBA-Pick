import { dispatchWorkflow, isAuthorizedCron } from "@/lib/cron/dispatch";

export const dynamic = "force-dynamic";

// Re-project tonight's NBA players late afternoon ET, after most injury news
// and before the 7 PM tips. (The morning grade run projects once already.)
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  return dispatchWorkflow("ml.yml", { cmd: "predict" });
}
