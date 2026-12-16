import { handleSchedule } from "@vercel/schedules";
import { runInvitationRetries } from "@/lib/whatsapp-retries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 240;

// vercel.json gives this function ONLY the private schedule/v1beta trigger.
// It has no public HTTP URL. Never change it to a public path schedule.
export const POST = handleSchedule(async metadata => {
  if (process.env.VERCEL_ENV !== "production" || metadata.name !== "whatsapp-invitation-retries") return;
  try {
    await runInvitationRetries();
  } catch { throw new Error("The retry worker is temporarily unavailable. Waiting invitations remain queued."); }
});
