import { prisma } from "./prisma";

/** Persist provider opt-outs/cooldowns for notifications as well as invitations. */
export async function recordNotificationRestriction(senderPhoneNumberId: string, recipient: string, code: number | null) {
  if (!senderPhoneNumberId || !recipient || ![131049, 131050].includes(code || 0)) return;
  const where = { senderPhoneNumberId_recipient: { senderPhoneNumberId, recipient } };
  const data = code === 131050 ? { optedOut: true } : { blockedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) };
  await prisma.whatsAppRecipientState.upsert({ where, create: { senderPhoneNumberId, recipient, ...data }, update: data });
}
