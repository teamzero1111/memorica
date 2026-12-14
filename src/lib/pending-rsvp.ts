import type { InvitedWeddingSummary } from "./auth-status";
import { missingEventDetails } from "./event-setup";

/** Automatic prompts skip answered invitations; a deliberate RSVP can review one. */
export function pendingRsvpEvents(events: InvitedWeddingSummary[], preferredSlug?: string, confirmRequested = false) {
  const seen = new Set<string>();
  return events.filter(event => {
    if (seen.has(event.id) || (event.myRsvpStatus !== "pending" && !(confirmRequested && event.slug === preferredSlug)) || missingEventDetails(event).length) return false;
    seen.add(event.id);
    return true;
  }).sort((a, b) => Number(b.slug === preferredSlug) - Number(a.slug === preferredSlug));
}

export function rsvpPromptKey(userId: string, signInSession: string | null) {
  return `memorica:pending-rsvp:${userId}:${signInSession || "current"}`;
}
