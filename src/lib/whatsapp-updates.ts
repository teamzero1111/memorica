// Server-only. Fan-out for host update broadcasts on WhatsApp.
// Never auto-called: only runs when the host explicitly confirms notifyWhatsApp
// for a specific update, and only when the update template is configured.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { validateIdentifier } from "./contact-validation";
import { accountGuest, canViewCelebration } from "./guest-access";
import {
  sendWhatsAppUpdateNotification,
  whatsappConfig,
  WhatsAppSendError,
} from "./whatsapp";
import type { EventUpdateDTO, WeddingDTO } from "./types";

export type BroadcastResult =
  | { status: "sent"; attempted: number; accepted: number }
  | {
      status: "skipped";
      reason:
        | "template_not_configured"
        | "sender_not_configured"
        | "no_recipients"
        | "error";
    };

const MAX_BROADCAST_RECIPIENTS = 250;
const SEND_CONCURRENCY = 5;

/** The count and actual sends use the same RSVP, role and explicit opt-in rules. */
export async function getEligibleUpdateRecipients(wedding: Pick<WeddingDTO, "id" | "ownerUserId">, guestId?: string) {
  const [guests, memberships, preferences] = await Promise.all([
    prisma.guest.findMany({
      where: { weddingId: wedding.id, linkedUser: { is: { accountStatus: "verified",  } } },
      select: { id: true, name: true, phone: true, linkedUserId: true, rsvpStatus: true, accessStatus:true, accessRequestedAt:true, accessReviewedAt:true, whatsappConsentAt:true, whatsappConsentPhone:true, rsvpUpdatedAt: true, linkedUser: { select: { whatsappPhone: true, whatsappConsentAt: true } } },
    }),
    prisma.eventMembership.findMany({ where: { weddingId: wedding.id }, select: { userId: true, role: true, membershipStatus:true, linkedGuestId: true } }),
    prisma.whatsAppRecipientState.findMany({ where: { senderPhoneNumberId: whatsappConfig().phoneNumberId, optedOut: true }, select: { recipient: true } }),
  ]);
  const organizers = new Set([wedding.ownerUserId, ...memberships.filter(row => row.membershipStatus === "active" && ["co_admin", "host"].includes(row.role)).map(row => row.userId)]);
  const optedOut = new Set(preferences.map(row => row.recipient));
  return guests.filter(guest => (!guestId || guest.id === guestId) && guest.id === accountGuest(guests, guest.linkedUserId!, memberships.find(row => row.userId === guest.linkedUserId)?.linkedGuestId)?.id && canViewCelebration(Boolean(guest.linkedUserId && organizers.has(guest.linkedUserId)), guest.rsvpStatus, memberships.find(row=>row.userId===guest.linkedUserId)?.membershipStatus === "revoked" ? "revoked" : guest.accessStatus))
    .filter(guest => (guest.whatsappConsentAt && guest.whatsappConsentPhone === guest.linkedUser?.whatsappPhone) || (!guest.accessRequestedAt && !guest.accessReviewedAt && guest.linkedUser?.whatsappConsentAt))
    .map(guest => ({ guestId: guest.id, name: guest.name, phone: guest.linkedUser?.whatsappPhone || guest.phone, consentAt: guest.whatsappConsentAt || guest.linkedUser!.whatsappConsentAt! }))
    .flatMap(guest => {
      try { const phone = validateIdentifier(guest.phone || "", "phone"); return optedOut.has(phone) ? [] : [{ ...guest, phone }]; }
      catch { return []; }
    });
}

export async function broadcastEventUpdate(params: {
  wedding: WeddingDTO;
  update: EventUpdateDTO;
}): Promise<BroadcastResult> {
  const config = whatsappConfig();
  if (!config.updateTemplateValid) {
    return { status: "skipped", reason: "template_not_configured" };
  }
  if (config.missing.length) {
    return { status: "skipped", reason: "sender_not_configured" };
  }

  const recipients = (await getEligibleUpdateRecipients(params.wedding)).slice(0, MAX_BROADCAST_RECIPIENTS);

  if (!recipients.length) {
    return { status: "skipped", reason: "no_recipients" };
  }

  const feedUrl = new URL(
    `/events/${params.wedding.slug}/social`,
    config.origin
  ).toString();

  let attempted = 0;
  let accepted = 0;

  for (let i = 0; i < recipients.length; i += SEND_CONCURRENCY) {
    const chunk = recipients.slice(i, i + SEND_CONCURRENCY);
    await Promise.all(
      chunk.map(async (recipient) => {
        const live = (await getEligibleUpdateRecipients(params.wedding, recipient.guestId))[0];
        if (!live) return;
        let normalized: string;
        try {
          normalized = validateIdentifier(live.phone || "", "phone");
        } catch {
          return;
        }
        const preferences = await prisma.whatsAppRecipientState.findUnique({ where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: config.phoneNumberId, recipient: normalized } } });
        if (preferences?.optedOut) return;

        const attemptToken = randomBytes(32).toString("hex");
        let row: { id: string };
        try {
          row = await prisma.whatsAppUpdateNotification.create({
            data: {
              updateId: params.update.id,
              guestId: recipient.guestId,
              recipient: normalized,
              consentAt: live.consentAt,
              attemptToken,
            },
            select: { id: true },
          });
        } catch (error) {
          if ((error as { code?: string }).code !== "P2002") throw error;
          return;
        }

        // The guest may have changed their RSVP or withdrawn consent while the
        // batch was running. Recheck immediately before handing it to Meta.
        const beforeSend = (await getEligibleUpdateRecipients(params.wedding, recipient.guestId))[0];
        if (!beforeSend || beforeSend.phone !== live.phone) {
          await prisma.whatsAppUpdateNotification.updateMany({ where: { id: row.id, attemptToken, status: "sending" }, data: { status: "cancelled", error: "Guest is no longer eligible for wedding updates." } });
          return;
        }
        attempted += 1;
        try {
          const messageId = await sendWhatsAppUpdateNotification({
            phone: normalized,
            name: beforeSend.name,
            title: params.wedding.eventTitle,
            updateText: params.update.textContent,
            url: feedUrl,
            attemptToken,
          });
          await prisma.whatsAppUpdateNotification.updateMany({
            where: { id: row.id, attemptToken, status: "sending" },
            data: { status: "accepted", messageId, error: null },
          });
          accepted += 1;
        } catch (error) {
          const known = error instanceof WhatsAppSendError;
          const message = known
            ? error.message
            : "The send result could not be confirmed. Check before resending.";
          await prisma.whatsAppUpdateNotification
            .updateMany({
              where: { id: row.id, attemptToken, status: "sending" },
              data: {
                status: known && !error.uncertain ? "failed" : "unconfirmed",
                error: message,
              },
            })
            .catch(() => undefined);
        }
      })
    );
  }

  return { status: "sent", attempted, accepted };
}
