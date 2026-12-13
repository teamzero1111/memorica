// Server-only. Fan-out for host update broadcasts on WhatsApp.
// Never auto-called: only runs when the host explicitly confirms notifyWhatsApp
// for a specific update, and only when the update template is configured.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { validateIdentifier } from "./contact-validation";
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

  const guests = await prisma.guest.findMany({
    where: { weddingId: params.wedding.id },
    select: {
      id: true,
      name: true,
      phone: true,
      linkedUser: { select: { whatsappPhone: true } },
    },
  });

  const recipients = guests
    .map((g) => ({
      guestId: g.id,
      name: g.name,
      phone: g.phone || g.linkedUser?.whatsappPhone || null,
    }))
    .filter((r) => Boolean(r.phone))
    .slice(0, MAX_BROADCAST_RECIPIENTS);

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
        let normalized: string;
        try {
          normalized = validateIdentifier(recipient.phone || "", "phone");
        } catch {
          return;
        }

        const attemptToken = randomBytes(32).toString("hex");
        let row: { id: string };
        try {
          row = await prisma.whatsAppUpdateNotification.create({
            data: {
              updateId: params.update.id,
              guestId: recipient.guestId,
              recipient: normalized,
              consentAt: new Date(),
              attemptToken,
            },
            select: { id: true },
          });
        } catch (error) {
          if ((error as { code?: string }).code !== "P2002") throw error;
          return;
        }

        attempted += 1;
        try {
          const messageId = await sendWhatsAppUpdateNotification({
            phone: normalized,
            name: recipient.name,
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
