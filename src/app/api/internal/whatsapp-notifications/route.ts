import { handleSchedule } from "@vercel/schedules";
import { runApprovalNotifications } from "@/lib/whatsapp-approvals";
import { runHostApprovalAlerts } from "@/lib/whatsapp-host-approval-alerts";
import { runTimelineNotifications } from "@/lib/whatsapp-timeline";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 240;

// Private schedule-only entry point. Never expose a public send endpoint.
export const POST = handleSchedule(async metadata => {
  if (process.env.VERCEL_ENV !== "production" || metadata.name !== "whatsapp-notifications") return;
  const results = await Promise.allSettled([runApprovalNotifications(), runTimelineNotifications(), runHostApprovalAlerts()]);
  if (results.some(result => result.status === "rejected")) throw new Error("A notification queue could not be processed.");
});
