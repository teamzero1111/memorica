// Server-only. One eligibility implementation for recipient counts, approval
// notifications and timeline post notification intents.
import { prisma } from "./prisma";
import { normalizeWhatsAppPhone } from "./contact-validation";
import { accountGuest, isEligibleWhatsAppNotificationRecipient } from "./guest-access";
import { whatsappConfig } from "./whatsapp";

export interface EligibleEventRecipient {
  guestId: string;
  invitationGroupId: string | null;
  userId: string;
  name: string;
  phone: string;
  consentAt: Date;
}

export { normalizeWhatsAppPhone } from "./contact-validation";

/**
 * The recipient number is the linked account's WhatsApp number (or the guest
 * record's number when the account has none). Every stored number must match
 * the normalized recipient, and the guest's explicit event consent must be
 * recorded for that same number.
 */
export function canonicalRecipientPhone(input: {
  guestPhone: string | null;
  accountPhone: string | null;
}): string | null {
  const rawGuest = input.guestPhone?.trim() || null;
  const rawAccount = input.accountPhone?.trim() || null;
  if (!rawGuest && !rawAccount) return null;
  const phone = normalizeWhatsAppPhone(rawAccount || rawGuest);
  if (!phone) return null;
  const guestNormalized = rawGuest ? normalizeWhatsAppPhone(rawGuest) : phone;
  const accountNormalized = rawAccount ? normalizeWhatsAppPhone(rawAccount) : phone;
  if (guestNormalized !== phone || accountNormalized !== phone) return null;
  return phone;
}

export async function getEligibleEventRecipients(
  weddingId: string,
  options?: { guestId?: string; invitationGroupId?: string | null }
): Promise<EligibleEventRecipient[]> {
  const senderPhoneNumberId = whatsappConfig().phoneNumberId;
  const [guests, memberships, preferences] = await Promise.all([
    prisma.guest.findMany({
      where: {
        weddingId,
        linkedUserId: { not: null },
        linkedUser: { is: { accountStatus: "verified" } },
      },
      select: {
        id: true,
        weddingId: true,
        name: true,
        phone: true,
        linkedUserId: true,
        rsvpStatus: true,
        invitationGroupId: true,
        accessStatus: true,
        whatsappConsentAt: true,
        whatsappConsentPhone: true,
        rsvpUpdatedAt: true,
        linkedUser: {
          select: {
            id: true,
            name: true,
            whatsappPhone: true,
            accountStatus: true,
          },
        },
      },
    }),
    prisma.eventMembership.findMany({
      where: { weddingId },
      select: {
        userId: true,
        role: true,
        membershipStatus: true,
        linkedGuestId: true,
      },
    }),
    senderPhoneNumberId
      ? prisma.whatsAppRecipientState.findMany({
          where: { senderPhoneNumberId, optedOut: true },
          select: { recipient: true },
        })
      : Promise.resolve([]),
  ]);

  const membershipByUser = new Map(memberships.map((row) => [row.userId, row]));
  const optedOut = new Set(preferences.map((row) => row.recipient));

  return guests.flatMap((guest) => {
    if (!guest.linkedUserId || !guest.linkedUser) return [];
    if (options?.invitationGroupId && guest.invitationGroupId !== options.invitationGroupId) return [];
    if (options?.guestId && guest.id !== options.guestId) return [];
    const membership = membershipByUser.get(guest.linkedUserId);
    const canonical =
      guest.id ===
      accountGuest(guests, guest.linkedUserId, membership?.linkedGuestId)?.id;
    const recipient = canonicalRecipientPhone({
      guestPhone: guest.phone,
      accountPhone: guest.linkedUser.whatsappPhone,
    });
    const consentPhone = normalizeWhatsAppPhone(guest.whatsappConsentPhone);
    if (
      !isEligibleWhatsAppNotificationRecipient({
        belongsToEvent: guest.weddingId === weddingId,
        linkedAccountVerified: guest.linkedUser.accountStatus === "verified",
        canonicalGuest: canonical,
        rsvpStatus: guest.rsvpStatus,
        accessStatus: guest.accessStatus,
        membershipStatus: membership?.membershipStatus ?? null,
        recipient,
        consentAt: guest.whatsappConsentAt,
        consentPhone,
        optedOut: recipient ? optedOut.has(recipient) : false,
      }) ||
      !recipient ||
      !guest.whatsappConsentAt
    ) {
      return [];
    }
    return [
      {
        guestId: guest.id,
        invitationGroupId: guest.invitationGroupId,
        userId: guest.linkedUserId,
        name: guest.name,
        phone: recipient,
        consentAt: guest.whatsappConsentAt,
      },
    ];
  });
}
