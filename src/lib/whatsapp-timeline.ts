// Private worker only. Publishing records intent; this worker performs bounded,
// idempotent delivery without requiring a host to keep their browser open.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { getEligibleEventRecipients } from "./notification-recipients";
import { postPath } from "./post-links";
import { timelineNotificationConfig, type TimelineNotificationKind } from "./whatsapp-notification-config";
import { recordNotificationRestriction } from "./whatsapp-recipient-restrictions";
import { sendPayload, WhatsAppSendError } from "./whatsapp";
import { validateIdentifier } from "./contact-validation";

type Config = ReturnType<typeof timelineNotificationConfig>;
export function timelineNotificationPayload(input: {
  kind: TimelineNotificationKind; phone: string; name: string; title: string;
  text: string; targetPath: string; attemptToken: string;
}, config: Config) {
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const url = new URL(input.targetPath, config.origin);
  if (url.origin !== config.origin || !url.pathname.startsWith("/events/")) throw new Error("Invalid notification destination.");
  const parameters = input.kind === "host_update"
    ? [input.name, input.title, clean(input.text).slice(0, 60), url.toString()]
    : [input.name, input.title, url.toString()];
  return { messaging_product: "whatsapp", to: validateIdentifier(input.phone, "phone").slice(1), type: "template",
    biz_opaque_callback_data: input.attemptToken,
    template: { name: config.template, language: { code: config.language },
      components: [{ type: "body", parameters: parameters.map(value => ({ type: "text", text: clean(value) })) }] } };
}

export async function runTimelineNotifications(transport: typeof fetch = fetch, options: { limit?: number; budgetMs?: number; postId?: string; concurrency?: number } = {}) {
  const configs = { host_update: timelineNotificationConfig("host_update"), general_post: timelineNotificationConfig("general_post") };
  const kinds = (Object.keys(configs) as TimelineNotificationKind[]).filter(kind => configs[kind].ready);
  if (!kinds.length) return { checked: 0, accepted: 0 };
  const deadline = Date.now() + Math.min(options.budgetMs ?? 170_000, 170_000);
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const scope = options.postId ? { postId: options.postId } : {};
  const concurrency = Math.min(Math.max(Math.floor(options.concurrency ?? 1), 1), 5);
  // The result of an interrupted send is ambiguous, never an automatic retry.
  await prisma.whatsAppUpdateNotification.updateMany({ where: { ...scope, status: "sending", updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
    data: { status: "unconfirmed", error: "The send result is unconfirmed. Check delivery before trying again." } });
  const rows = await prisma.whatsAppUpdateNotification.findMany({ where: { ...scope, status: "prepared", kind: { in: kinds } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit });
  let checked = 0, accepted = 0;
  const processRow = async (row: typeof rows[number]) => {
    const kind = row.kind as TimelineNotificationKind;
    const config = timelineNotificationConfig(kind);
    if (!config.ready || !config.startAt) return;
    const state = await prisma.whatsAppRecipientState.findUnique({ where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: config.phoneNumberId, recipient: row.recipient } } });
    if (kind === "general_post" && state?.blockedUntil && state.blockedUntil > new Date() && !state.optedOut) return;
    const token = randomBytes(32).toString("hex");
    const claim = await prisma.whatsAppUpdateNotification.updateMany({ where: { id: row.id, status: "prepared", attemptToken: null },
      data: { status: "sending", attemptToken: token, senderPhoneNumberId: config.phoneNumberId,
        templateName: config.template, templateLanguage: config.language, error: null } });
    if (!claim.count) return;
    checked++;
    const owned = { id: row.id, status: "sending", attemptToken: token };
    const cancel = async (error: string) => prisma.whatsAppUpdateNotification.updateMany({ where: owned, data: { status: "cancelled", error } });
    if (row.createdAt < config.startAt || row.createdAt < new Date(Date.now() - 24 * 60 * 60_000)) {
      await cancel("This notification predates activation or is too old to send."); return;
    }
    const post = row.postId ? await prisma.socialPost.findUnique({ where: { id: row.postId }, include: { wedding: true, sourceUpdate: true } }) : null;
    if (!post || post.space !== "social" || post.status !== "approved" || post.weddingId !== (await prisma.guest.findUnique({ where: { id: row.guestId }, select: { weddingId: true } }))?.weddingId ||
      row.targetPath !== postPath(post.wedding.slug, post.id)) {
      await cancel("This post is no longer available for notifications."); return;
    }
    const authorRole = await prisma.eventMembership.findUnique({ where: { weddingId_userId: { weddingId: post.weddingId, userId: post.authorUserId } } });
    if (post.authorUserId !== post.wedding.ownerUserId && !(authorRole?.membershipStatus === "active" && ["host", "co_admin"].includes(authorRole.role))) {
      await cancel("This post is no longer published by an event organizer."); return;
    }
    // Existing announcements may have been queued using the general-post
    // template. Do not send those legacy notifications after this rollout.
    if (kind === "general_post" && (post.kind === "announcement" || post.sourceUpdateId)) {
      await cancel("This announcement was queued before announcement notifications were enabled."); return;
    }
    if (row.updateId !== post.sourceUpdateId) {
      await cancel("This notification no longer matches its published announcement."); return;
    }
    if (kind === "host_update" && (!post.content.trim() ||
      (post.wedding.endDate || post.wedding.date) < new Date(Date.now() - 24 * 60 * 60_000))) {
      await cancel("The event-detail template does not apply to this post."); return;
    }
    const eligible = (await getEligibleEventRecipients(post.weddingId, { guestId: row.guestId, invitationGroupId: post.invitationGroupId }))[0];
    if (!eligible || eligible.phone !== row.recipient || eligible.consentAt.getTime() !== row.consentAt.getTime()) {
      await cancel("The guest no longer meets the WhatsApp notification rules."); return;
    }
    // Recheck switches/opt-outs immediately before the provider call.
    const liveConfig = timelineNotificationConfig(kind);
    const liveState = await prisma.whatsAppRecipientState.findUnique({ where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: config.phoneNumberId, recipient: row.recipient } } });
    if (!liveConfig.ready || liveConfig.template !== config.template || liveConfig.phoneNumberId !== config.phoneNumberId || liveState?.optedOut) {
      await cancel("Notification configuration or recipient preferences changed."); return;
    }
    if (kind === "general_post" && liveState?.blockedUntil && liveState.blockedUntil > new Date()) {
      await prisma.whatsAppUpdateNotification.updateMany({ where: owned, data: { status: "prepared", attemptToken: null, error: "Waiting for the recipient’s marketing delivery cooldown." } });
      return;
    }
    try {
      const messageId = await sendPayload(timelineNotificationPayload({ kind, phone: eligible.phone, name: eligible.name,
        title: post.wedding.eventTitle, text: post.sourceUpdate?.textContent || post.content,
        targetPath: row.targetPath!, attemptToken: token }, liveConfig), liveConfig, transport);
      // A webhook can arrive before this HTTP response. Never overwrite it.
      await prisma.whatsAppUpdateNotification.updateMany({ where: owned, data: { status: "accepted", messageId, error: null } });
      accepted++;
    } catch (error) {
      const known = error instanceof WhatsAppSendError;
      await prisma.whatsAppUpdateNotification.updateMany({ where: owned,
        data: { status: known && !error.uncertain ? "failed" : "unconfirmed",
          error: known ? error.message : "The provider result is unconfirmed. Check before sending again." } });
      if (known) await recordNotificationRestriction(config.phoneNumberId, row.recipient, error.code);
    }
  };
  let nextRow = 0;
  const results = await Promise.allSettled(Array.from({ length: Math.min(concurrency, rows.length) }, async () => {
    while (Date.now() < deadline && nextRow < rows.length) {
      await processRow(rows[nextRow++]);
    }
  }));
  // Keep every concurrent send alive even when another lane encounters a DB error.
  if (results.some(result => result.status === "rejected")) throw new Error("A timeline notification batch could not be completed.");
  return { checked, accepted };
}
