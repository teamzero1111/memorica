import type { GuestDTO } from "./types";

export type GuestInvitationStage = "remaining" | "pending" | "yes" | "no" | "maybe";

// RSVP responses take precedence, including records imported before invite tracking.
export function guestInvitationStage(guest: Pick<GuestDTO, "rsvpStatus" | "invitationStatus">): GuestInvitationStage {
  if (guest.rsvpStatus !== "pending") return guest.rsvpStatus;
  return guest.invitationStatus === "not_shared" ? "remaining" : "pending";
}
