/** Attendance is separate from membership. Organizers retain their role access. */
export function canViewCelebration(isOrganizer: boolean, rsvpStatus?: string | null, accessStatus?: string | null): boolean {
  return isOrganizer || (rsvpStatus === "yes" && accessStatus === "approved");
}

/** Use the account's chosen RSVP record, rather than an older duplicate Yes. */
export function accountGuest<T extends { id: string; linkedUserId: string | null; rsvpUpdatedAt?: Date | string | null }>(guests: T[], userId: string, linkedGuestId?: string | null): T | undefined {
  const owned = guests.filter(guest => guest.linkedUserId === userId);
  return owned.find(guest => guest.id === linkedGuestId) || owned.sort((a, b) => (b.rsvpUpdatedAt ? new Date(b.rsvpUpdatedAt).getTime() : 0) - (a.rsvpUpdatedAt ? new Date(a.rsvpUpdatedAt).getTime() : 0))[0];
}

export type GuestAccessStatus = "pending" | "approved" | "declined" | "revoked";
export function guestAccessLabel(status?: string | null, rsvp?: string | null) {
  if (status === "revoked") return "Access removed";
  if (status === "declined") return "Request declined";
  if (rsvp !== "yes") return "Invitation only";
  return status === "approved" ? "Wedding Circle approved" : "Waiting for host approval";
}
