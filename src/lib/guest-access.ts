import { normalizeWhatsAppPhone } from "./contact-validation";

/** Attendance is separate from membership. Organizers retain their role access. */
export function canViewCelebration(isOrganizer: boolean, rsvpStatus?: string | null, accessStatus?: string | null): boolean {
  return isOrganizer || (rsvpStatus === "yes" && accessStatus === "approved");
}

/** Use the account's chosen RSVP record, rather than an older duplicate Yes. */
export function accountGuest<T extends { id: string; linkedUserId: string | null; rsvpUpdatedAt?: Date | string | null }>(guests: T[], userId: string, linkedGuestId?: string | null): T | undefined {
  const owned = guests.filter(guest => guest.linkedUserId === userId);
  return owned.find(guest => guest.id === linkedGuestId) || owned.sort((a, b) => (b.rsvpUpdatedAt ? new Date(b.rsvpUpdatedAt).getTime() : 0) - (a.rsvpUpdatedAt ? new Date(a.rsvpUpdatedAt).getTime() : 0))[0];
}

/**
 * Server-enforced recipient rule for WhatsApp notifications. Phone numbers are
 * never consent or proof of identity: the account must be linked and verified,
 * attendance and Wedding Circle access must be approved, and the guest must
 * have explicitly consented for the exact normalized recipient number.
 */
export interface WhatsAppNotificationEligibility {
  belongsToEvent: boolean;
  linkedAccountVerified: boolean;
  canonicalGuest: boolean;
  rsvpStatus?: string | null;
  accessStatus?: string | null;
  membershipStatus?: string | null;
  recipient: string | null;
  consentAt?: Date | string | null;
  consentPhone: string | null;
  optedOut?: boolean;
}

export function isEligibleWhatsAppNotificationRecipient(
  input: WhatsAppNotificationEligibility
): boolean {
  return Boolean(
    input.belongsToEvent &&
      input.linkedAccountVerified &&
      input.canonicalGuest &&
      input.rsvpStatus === "yes" &&
      input.accessStatus === "approved" &&
      input.membershipStatus !== "revoked" &&
      input.recipient &&
      input.consentAt &&
      input.consentPhone === input.recipient &&
      !input.optedOut
  );
}

export type GuestAccessStatus = "pending" | "approved" | "declined" | "revoked";
export function guestAccessLabel(status?: string | null, rsvp?: string | null) {
  if (status === "revoked") return "Access removed";
  if (status === "declined") return "Request declined";
  if (rsvp !== "yes") return "Invitation only";
  return status === "approved" ? "Wedding Circle approved" : "Waiting for host approval";
}

/** Return the current viewer's number only for consent recorded on that number. */
export function savedWhatsAppConsentNumber(
  guest: {
    linkedUserId?: string | null;
    phone?: string | null;
    whatsappConsentAt?: Date | null;
    whatsappConsentPhone?: string | null;
  } | null | undefined,
  viewer: { id: string; whatsappPhone?: string | null } | null | undefined,
): string | null {
  if (!viewer || guest?.linkedUserId !== viewer.id || !guest.whatsappConsentAt) return null;
  const current = normalizeWhatsAppPhone(viewer.whatsappPhone);
  return current && normalizeWhatsAppPhone(guest.phone) === current &&
    normalizeWhatsAppPhone(guest.whatsappConsentPhone) === current ? current : null;
}
