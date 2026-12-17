// Server-only. Retry state survives server restarts; no timers or raw Meta payloads.
import { randomBytes } from "node:crypto";
import { Prisma, WhatsAppInvitation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getWeddingAccess } from "@/lib/db";
import { missingEventDetails } from "@/lib/event-setup";
import { resolveInvitationChoiceForEvent } from "@/lib/invitations";
import { validateIdentifier } from "@/lib/contact-validation";
import { sendWhatsAppInvitation, whatsappConfig, whatsappHostAuthorized, WhatsAppSendError } from "@/lib/whatsapp";

export const RETRY_DELAY_MS = 24 * 60 * 60 * 1000;
export const MAX_AUTO_RETRIES = 3;
type Tx = Prisma.TransactionClient;
type ReportStatus = "sent" | "delivered" | "read" | "failed";
const predecessors: Record<ReportStatus, string[]> = {
  sent: ["sending", "unconfirmed", "accepted"],
  delivered: ["sending", "unconfirmed", "accepted", "sent", "failed"],
  read: ["sending", "unconfirmed", "accepted", "sent", "delivered", "failed"],
  failed: ["sending", "unconfirmed", "accepted", "sent"],
};
export class InvitationRetryError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}
export function invitationErrorCode(row: Pick<WhatsAppInvitation, "errorCode" | "error">) {
  return row.errorCode ?? Number(/code (\d+)\b/.exec(row.error || "")?.[1] || 0);
}

async function lockRecipient(tx: Tx, senderPhoneNumberId: string, recipient: string) {
  const where = { senderPhoneNumberId_recipient: { senderPhoneNumberId, recipient } };
  await tx.whatsAppRecipientState.upsert({ where, create: { senderPhoneNumberId, recipient }, update: {} });
  await tx.$queryRaw`SELECT "recipient" FROM "WhatsAppRecipientState" WHERE "senderPhoneNumberId" = ${senderPhoneNumberId} AND "recipient" = ${recipient} FOR UPDATE`;
  // Include legacy failures recorded before recipient-wide state existed.
  const legacy = await tx.whatsAppInvitation.findMany({ where: {
    recipient, status: "failed", OR: [{ senderPhoneNumberId }, { senderPhoneNumberId: null }],
  }, select: { errorCode: true, error: true, statusAt: true, updatedAt: true } });
  const state = await tx.whatsAppRecipientState.findUniqueOrThrow({ where });
  const until = Math.max(state.blockedUntil?.getTime() || 0, ...legacy.filter(r => invitationErrorCode(r) === 131049).map(r => (r.statusAt || r.updatedAt).getTime() + RETRY_DELAY_MS));
  const optedOut = state.optedOut || legacy.some(r => invitationErrorCode(r) === 131050);
  if (until !== (state.blockedUntil?.getTime() || 0) || optedOut !== state.optedOut) {
    return tx.whatsAppRecipientState.update({ where, data: { blockedUntil: until ? new Date(until) : null, optedOut } });
  }
  return state;
}

function snapshot(actorId: string, enabled: boolean) {
  const config = whatsappConfig();
  return { authorizedByUserId: actorId, autoRetryEnabled: enabled, senderPhoneNumberId: config.phoneNumberId, templateName: config.template, templateLanguage: config.language };
}

export async function reserveInvitationSend(input: { guestId: string; invitationKey: string; recipient: string; actorId: string; autoRetry: boolean }) {
  const config = whatsappConfig();
  return prisma.$transaction(async tx => {
    const state = await lockRecipient(tx, config.phoneNumberId, input.recipient);
    if (state.optedOut) throw new InvitationRetryError("This recipient opted out of marketing messages. Do not resend.");
    const previous = await tx.whatsAppInvitation.findUnique({ where: { guestId_invitationKey: { guestId: input.guestId, invitationKey: input.invitationKey } } });
    if (previous?.status === "queued" && previous.autoRetryEnabled && previous.nextRetryAt) return { delivery: previous, queued: true };
    if (previous && !["failed", "queued"].includes(previous.status)) throw new InvitationRetryError(["accepted", "sent", "delivered", "read"].includes(previous.status) ? "This invitation has already been accepted by WhatsApp. Check its delivery status." : "An earlier send is pending or unconfirmed. Check before sending again.");
    if (state.inFlightUntil && state.inFlightUntil > new Date(Date.now())) throw new InvitationRetryError("Another invitation is being sent to this recipient. Please wait.");
    const blocked = state.blockedUntil && state.blockedUntil > new Date(Date.now()) ? state.blockedUntil : null;
    if (blocked && !input.autoRetry) throw new InvitationRetryError(`Retry paused by Memorica until ${blocked.toISOString()}, following Meta’s 24-hour retry guidance.`);
    if (blocked && previous && previous.retryCount >= MAX_AUTO_RETRIES) throw new InvitationRetryError("The automatic retry limit has been reached. Review this guest before another send.");
    const token = blocked ? null : randomBytes(32).toString("hex");
    const data = { ...snapshot(input.actorId, input.autoRetry), recipient: input.recipient, consentAt: new Date(Date.now()), status: blocked ? (previous?.status === "failed" ? "failed" : "queued") : "sending", attemptToken: token, nextRetryAt: blocked, retryStoppedReason: null,
      ...(blocked && previous ? { statusAt: previous.statusAt || previous.updatedAt } : {}),
      ...(!blocked ? { error: null, errorCode: null, messageId: null, statusAt: null } : {}) };
    const delivery = previous
      ? await tx.whatsAppInvitation.update({ where: { id: previous.id }, data })
      : await tx.whatsAppInvitation.create({ data: { ...data, guestId: input.guestId, invitationKey: input.invitationKey } });
    if (token) {
      await tx.whatsAppInvitationAttempt.create({ data: { invitationId: delivery.id, attemptToken: token } });
      await tx.whatsAppRecipientState.update({ where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: config.phoneNumberId, recipient: input.recipient } }, data: { inFlightToken: token, inFlightUntil: new Date(Date.now() + 120_000) } });
    }
    return { delivery, queued: Boolean(blocked) };
  }, { timeout: 15000 });
}

// Called only with a verified webhook report, or a definitive Meta HTTP rejection.
// Returns true when this is an invitation report (including stale/duplicate reports).
export async function applyInvitationReport(report: { messageId: string | null; attemptToken: string | null; status: ReportStatus; statusAt: Date; errorCode: number | null; error: string | null }) {
  const matches = [...(report.messageId ? [{ messageId: report.messageId }] : []), ...(report.attemptToken ? [{ attemptToken: report.attemptToken }] : [])];
  if (!matches.length) return false;
  return prisma.$transaction(async tx => {
    const attempt = await tx.whatsAppInvitationAttempt.findFirst({ where: { OR: matches } });
    const candidate = attempt
      ? await tx.whatsAppInvitation.findUnique({ where: { id: attempt.invitationId } })
      : await tx.whatsAppInvitation.findFirst({ where: { OR: matches } });
    if (!candidate) return false;
    const target = attempt || candidate;
    if ((report.attemptToken && target.attemptToken !== report.attemptToken) || (target.messageId && target.messageId !== report.messageId)) return true;
    const sender = candidate.senderPhoneNumberId || whatsappConfig().phoneNumberId;
    const state = await lockRecipient(tx, sender, candidate.recipient);
    await tx.$queryRaw`SELECT "id" FROM "WhatsAppInvitation" WHERE "id" = ${candidate.id} FOR UPDATE`;
    const current = await tx.whatsAppInvitation.findUniqueOrThrow({ where: { id: candidate.id } });
    const liveAttempt = attempt ? await tx.whatsAppInvitationAttempt.findUniqueOrThrow({ where: { id: attempt.id } }) : null;
    const before = liveAttempt || current;
    if (!predecessors[report.status].includes(before.status)) return true;
    const data = { status: report.status, messageId: report.messageId, statusAt: report.statusAt, errorCode: report.status === "failed" ? report.errorCode : null, error: report.status === "failed" ? report.error : null };
    if (liveAttempt) await tx.whatsAppInvitationAttempt.update({ where: { id: liveAttempt.id }, data });
    const failureAt = Math.max(report.statusAt.getTime(), before.createdAt.getTime());
    const next = new Date(Math.max(failureAt + RETRY_DELAY_MS, state.blockedUntil?.getTime() || 0));
    const isCurrent = current.attemptToken === before.attemptToken && (!current.messageId || current.messageId === report.messageId);
    if (isCurrent) {
      const schedule = report.status === "failed" && report.errorCode === 131049 && current.autoRetryEnabled && current.retryCount < MAX_AUTO_RETRIES;
      await tx.whatsAppInvitation.update({ where: { id: current.id }, data: { ...data,
        nextRetryAt: schedule ? next : null,
        retryStoppedReason: schedule ? null : ["delivered", "read"].includes(report.status) ? "delivered" : report.status === "failed" ? (report.errorCode === 131050 ? "opted_out" : current.retryCount >= MAX_AUTO_RETRIES && report.errorCode === 131049 ? "limit_reached" : "needs_attention") : null,
        ...(["delivered", "read"].includes(report.status) || (report.status === "failed" && !schedule) ? { autoRetryEnabled: false } : {}),
      } });
    } else if (["delivered", "read"].includes(report.status)) {
      // An older attempt delivered: preserve the latest attempt's status while
      // preventing further automatic duplicates of this invitation.
      await tx.whatsAppInvitation.update({ where: { id: current.id }, data: { autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "delivered" } });
    }
    const recipientWhere = { senderPhoneNumberId_recipient: { senderPhoneNumberId: sender, recipient: current.recipient } };
    await tx.whatsAppRecipientState.update({ where: recipientWhere, data: {
      ...(report.status === "failed" && report.errorCode === 131049 ? { blockedUntil: next } : {}),
      ...(report.status === "failed" && report.errorCode === 131050 ? { optedOut: true } : {}),
      ...(state.inFlightToken === before.attemptToken ? { inFlightToken: null, inFlightUntil: null } : {}),
    } });
    if (report.status === "failed" && report.errorCode === 131050) await tx.whatsAppInvitation.updateMany({ where: { recipient: current.recipient, senderPhoneNumberId: sender, autoRetryEnabled: true }, data: { autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "opted_out" } });
    return true;
  }, { timeout: 15000 });
}

export async function completeInvitationSend(delivery: WhatsAppInvitation, payload: Parameters<typeof sendWhatsAppInvitation>[0], transport: typeof sendWhatsAppInvitation = sendWhatsAppInvitation) {
  const token = delivery.attemptToken!;
  try {
    const messageId = await transport({ ...payload, attemptToken: token });
    await prisma.$transaction([
      prisma.whatsAppInvitationAttempt.updateMany({ where: { attemptToken: token, status: "sending" }, data: { status: "accepted", messageId } }),
      prisma.whatsAppInvitation.updateMany({ where: { id: delivery.id, attemptToken: token, status: "sending" }, data: { status: "accepted", messageId, error: null, errorCode: null } }),
      prisma.guest.updateMany({ where: { id: delivery.guestId, invitationStatus: "not_shared" }, data: { invitationKey: delivery.invitationKey, invitationStatus: "link_shared" } }),
    ]);
    return { status: "accepted" as const, message: "WhatsApp accepted the invitation. Delivery is not yet confirmed." };
  } catch (cause) {
    if (cause instanceof WhatsAppSendError && !cause.uncertain) {
      await applyInvitationReport({ messageId: null, attemptToken: token, status: "failed", statusAt: new Date(Date.now()), errorCode: cause.code, error: cause.code ? `Meta code ${cause.code}: ${cause.message}` : cause.message });
    } else {
      // A crash/timeout after dispatch might still have delivered. Never retry it.
      await prisma.$transaction([
        prisma.whatsAppInvitationAttempt.updateMany({ where: { attemptToken: token, status: "sending" }, data: { status: "unconfirmed", error: "The send result is unconfirmed. Check delivery before resending." } }),
        prisma.whatsAppInvitation.updateMany({ where: { id: delivery.id, attemptToken: token, status: "sending" }, data: { status: "unconfirmed", autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "unconfirmed", error: "The send result is unconfirmed. Check delivery before resending." } }),
      ]);
    }
    const latest = await prisma.whatsAppInvitation.findUniqueOrThrow({ where: { id: delivery.id } });
    if (latest.nextRetryAt) return { status: "retry_scheduled" as const, message: "Delivery failed. An automatic retry is scheduled after 24 hours." };
    throw new InvitationRetryError(cause instanceof WhatsAppSendError ? cause.message : "The send result is unconfirmed. Check delivery before resending.", 502);
  } finally {
    await prisma.whatsAppRecipientState.updateMany({ where: { inFlightToken: token }, data: { inFlightToken: null, inFlightUntil: null } });
  }
}

async function retryContext(delivery: WhatsAppInvitation) {
  if (!delivery.authorizedByUserId) return null;
  const user = await prisma.user.findUnique({ where: { id: delivery.authorizedByUserId } });
  const guest = await prisma.guest.findUnique({ where: { id: delivery.guestId } });
  if (!user || user.accountStatus !== "verified" || !guest || guest.rsvpStatus !== "pending" || ["opened", "responded"].includes(guest.invitationStatus)) return null;
  const access = await getWeddingAccess(guest.weddingId, user.id);
  const wedding = access.wedding;
  if (!wedding || !whatsappHostAuthorized({ email: user.email, googleSub: user.googleSub, accountStatus: "verified" }, access.canManage) || missingEventDetails(wedding).length) return null;
  const ceremony = wedding.setup.subEvents.find(sub => sub.id === delivery.invitationKey);
  const ends = Math.min(new Date(wedding.endDate || wedding.date).getTime() + RETRY_DELAY_MS, ceremony?.to ? Date.parse(ceremony.to + "Z") : Infinity);
  if (ends <= Date.now()) return null;
  let phone: string;
  try { phone = validateIdentifier(guest.phone || "", "phone"); } catch { return null; }
  const config = whatsappConfig();
  if (config.weddingTemplate && wedding.eventType !== "Wedding") return null;
  if (phone !== delivery.recipient || config.missing.length || delivery.senderPhoneNumberId !== config.phoneNumberId || delivery.templateName !== config.template || delivery.templateLanguage !== config.language) return null;
  const choice = await resolveInvitationChoiceForEvent(wedding, delivery.invitationKey);
  if (!choice) return null;
  const url = new URL(`/invite/${wedding.slug}`, config.origin);
  url.searchParams.set("guest", guest.inviteToken); url.searchParams.set("invitation", choice.key);
  return { phone, name: guest.name, title: choice.title, groomName: wedding.setup.groomName, brideName: wedding.setup.brideName, url: url.toString() };
}

export async function changeInvitationRetry(id: string, actorId: string, enable: boolean) {
  const row = await prisma.whatsAppInvitation.findUniqueOrThrow({ where: { id } });
  if (!enable) {
    const result = await prisma.whatsAppInvitation.updateMany({ where: { id, status: { not: "sending" } }, data: { autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "cancelled" } });
    if (!result.count) throw new InvitationRetryError("A send is already in progress. Its delivery result must be checked.");
    return;
  }
  if (row.status !== "failed" || invitationErrorCode(row) !== 131049 || row.retryCount >= MAX_AUTO_RETRIES) throw new InvitationRetryError("Only confirmed 131049 failures below the retry limit can be scheduled.");
  const candidate = { ...row, ...snapshot(actorId, true) };
  if (!await retryContext(candidate)) throw new InvitationRetryError("This invitation needs review: check the event dates, recipient, RSVP and saved invitation.");
  await prisma.$transaction(async tx => {
    const state = await lockRecipient(tx, candidate.senderPhoneNumberId!, candidate.recipient);
    if (state.optedOut) throw new InvitationRetryError("This recipient opted out. Do not resend.");
    const nextRetryAt = new Date(Math.max(Date.now(), (row.statusAt || row.updatedAt).getTime() + RETRY_DELAY_MS, state.blockedUntil?.getTime() || 0));
    const result = await tx.whatsAppInvitation.updateMany({ where: { id, status: "failed", attemptToken: row.attemptToken, retryCount: row.retryCount }, data: { ...snapshot(actorId, true), statusAt: row.statusAt || row.updatedAt, nextRetryAt, retryStoppedReason: null } });
    if (!result.count) throw new InvitationRetryError("The send status changed. Refresh before scheduling a retry.");
  });
}

export async function runInvitationRetries(transport: typeof sendWhatsAppInvitation = sendWhatsAppInvitation) {
  const started = Date.now();
  // An abandoned claimed send is ambiguous, not permission for another dispatch.
  await prisma.whatsAppInvitation.updateMany({ where: { status: "sending", autoRetryEnabled: true, updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } }, data: { status: "unconfirmed", autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "unconfirmed" } });
  const rows = await prisma.whatsAppInvitation.findMany({ where: { autoRetryEnabled: true, nextRetryAt: { lte: new Date(Date.now()) }, status: { in: ["failed", "queued"] } }, orderBy: [{ nextRetryAt: "asc" }, { id: "asc" }], take: 100 });
  let cursor = 0, dispatched = 0;
  async function work() {
    while (cursor < rows.length && Date.now() - started < 180_000) {
      const row = rows[cursor++];
      const payload = await retryContext(row);
      if (!payload) { await prisma.whatsAppInvitation.updateMany({ where: { id: row.id, attemptToken: row.attemptToken, status: { in: ["failed", "queued"] } }, data: { autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: "needs_attention" } }); continue; }
      const claimed = await prisma.$transaction(async tx => {
        const state = await lockRecipient(tx, row.senderPhoneNumberId!, row.recipient);
        await tx.$queryRaw`SELECT "id" FROM "WhatsAppInvitation" WHERE "id" = ${row.id} FOR UPDATE`;
        const current = await tx.whatsAppInvitation.findUniqueOrThrow({ where: { id: row.id } });
        if (current.recipient !== row.recipient || current.senderPhoneNumberId !== row.senderPhoneNumberId || current.authorizedByUserId !== row.authorizedByUserId || current.attemptToken !== row.attemptToken || current.templateName !== row.templateName || current.templateLanguage !== row.templateLanguage) return null;
        if (!current.autoRetryEnabled || !current.nextRetryAt || current.nextRetryAt > new Date(Date.now()) || !["failed", "queued"].includes(current.status)) return null;
        const alreadyDelivered = await tx.whatsAppInvitationAttempt.count({ where: { invitationId: row.id, status: { in: ["delivered", "read"] } } });
        if (state.optedOut || current.retryCount >= MAX_AUTO_RETRIES || (current.status === "failed" && invitationErrorCode(current) !== 131049) || alreadyDelivered) {
          await tx.whatsAppInvitation.update({ where: { id: row.id }, data: { autoRetryEnabled: false, nextRetryAt: null, retryStoppedReason: state.optedOut ? "opted_out" : alreadyDelivered ? "delivered" : current.retryCount >= MAX_AUTO_RETRIES ? "limit_reached" : "needs_attention" } }); return null;
        }
        const due = Math.max(state.blockedUntil?.getTime() || 0, state.inFlightUntil?.getTime() || 0,
          current.status === "failed" ? (current.statusAt || current.updatedAt).getTime() + RETRY_DELAY_MS : 0);
        if (due > Date.now()) { await tx.whatsAppInvitation.update({ where: { id: row.id }, data: { nextRetryAt: new Date(due) } }); return null; }
        const token = randomBytes(32).toString("hex");
        const delivery = await tx.whatsAppInvitation.update({ where: { id: row.id }, data: { status: "sending", attemptToken: token, messageId: null, statusAt: null, error: null, errorCode: null, nextRetryAt: null, retryCount: { increment: current.status === "queued" ? 0 : 1 }, retryStoppedReason: null } });
        await tx.whatsAppInvitationAttempt.create({ data: { invitationId: row.id, attemptToken: token } });
        await tx.whatsAppRecipientState.update({ where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: row.senderPhoneNumberId!, recipient: row.recipient } }, data: { inFlightToken: token, inFlightUntil: new Date(Date.now() + 120_000) } });
        return delivery;
      }, { timeout: 15000 });
      if (claimed) {
        dispatched++;
        try { await completeInvitationSend(claimed, payload, transport); }
        catch (cause) { if (!(cause instanceof InvitationRetryError)) throw cause; }
      }
    }
  }
  const results = await Promise.allSettled(Array.from({ length: 4 }, work));
  if (results.some(result => result.status === "rejected")) throw new Error("A retry worker was interrupted. Unclaimed invitations remain queued.");
  return { checked: rows.length, dispatched };
}
