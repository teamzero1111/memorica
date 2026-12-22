// Server-only. Timeline post notification intents and the legacy direct
// host-update sender. Publishing only prepares durable intent rows; no live
// WhatsApp delivery runs from publishing in this release.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { validateIdentifier } from "./contact-validation";
import { getEligibleEventRecipients } from "./notification-recipients";
import { postPath } from "./post-links";
import { timelineNotificationConfig } from "./whatsapp-notification-config";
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
        | "template_not_applicable"
        | "no_recipients"
        | "error";
    };

const MAX_BROADCAST_RECIPIENTS = 250;
const SEND_CONCURRENCY = 5;

export type PostNotificationKind = "host_update" | "general_post";

export type PostNotificationPreparation = {
  status: "not_requested" | "prepared" | "no_eligible_recipients" | "error";
  kind: PostNotificationKind;
  eligibleCount: number;
  preparedCount: number;
  targetPath: string;
  postId?: string;
  immediateDeliveryStarted?: boolean;
  deliveryEnabled: boolean;
  error?: string;
};

/** Only genuine event-information changes may use the host-update template. */
export function notificationKindForUpdateCategory(
  category?: string | null
): PostNotificationKind {
  return category === "schedule" || category === "logistics"
    ? "host_update"
    : "general_post";
}

/**
 * The UI count, approval preparation and timeline intent preparation all use
 * this single eligibility function. Owners/co-admins are not exempt: the guest
 * record itself must be Yes, approved, linked to a verified account, have a
 * valid normalized number and explicit consent for that exact number.
 */
export async function getEligibleUpdateRecipients(
  wedding: Pick<WeddingDTO, "id" | "ownerUserId">,
  guestId?: string,
  invitationGroupId?: string | null
) {
  const rows = await getEligibleEventRecipients(
    wedding.id,
    { guestId, invitationGroupId }
  );
  return rows.map((row) => ({
    guestId: row.guestId,
    invitationGroupId: row.invitationGroupId,
    name: row.name,
    phone: row.phone,
    consentAt: row.consentAt,
  }));
}

/**
 * Prepare one durable intent per eligible recipient only after a host-selected
 * timeline post or announcement has been published. This function never sends
 * a WhatsApp message and is idempotent per post/guest.
 */
export async function preparePostNotificationIntents(input: {
  wedding: Pick<WeddingDTO, "id" | "slug">;
  postId: string;
  updateId?: string | null;
  category?: string | null;
  eventInformationUpdate?: boolean;
  requested: boolean;
}): Promise<PostNotificationPreparation> {
  const kind: PostNotificationKind = input.eventInformationUpdate === true
    ? "host_update"
    : input.updateId ? notificationKindForUpdateCategory(input.category) : "general_post";
  const targetPath = input.postId ? postPath(input.wedding.slug, input.postId) : "";
  if (!input.requested) {
    return {
      status: "not_requested",
      kind,
      eligibleCount: 0,
      preparedCount: 0,
      targetPath,
      deliveryEnabled: false,
    };
  }
  try {
    const post = await prisma.socialPost.findFirstOrThrow({
      where: { id: input.postId, weddingId: input.wedding.id, status: "approved", space: "social" },
      select: { invitationGroupId: true },
    });
    const recipients = await getEligibleEventRecipients(input.wedding.id, { invitationGroupId: post.invitationGroupId });
    if (!recipients.length) {
      return {
        status: "no_eligible_recipients",
        kind,
        eligibleCount: 0,
        preparedCount: 0,
        targetPath,
        deliveryEnabled: false,
      };
    }
    const config = whatsappConfig();
    const deliveryConfig = timelineNotificationConfig(kind);
    // The host-update template is approved only for changed event details.
    // Social/photo activity uses its separate general-post template.
    // Only organizer-authorized publishing routes can declare an information update.
    const templateName =
      kind === "host_update" ? config.updateTemplate || "memorica_wedding_host_update"
        : deliveryConfig.ready ? deliveryConfig.template : null;
    const templateLanguage = templateName ? config.language || "en_US" : null;
    const result = await prisma.whatsAppUpdateNotification.createMany({
      data: recipients.map((recipient) => ({
        updateId: input.updateId ?? null,
        postId: input.postId,
        guestId: recipient.guestId,
        recipient: recipient.phone,
        consentAt: recipient.consentAt,
        kind,
        templateName,
        templateLanguage,
        targetPath,
        status: "prepared",
      })),
      skipDuplicates: true,
    });
    return {
      status: "prepared",
      kind,
      eligibleCount: recipients.length,
      preparedCount: result.count,
      postId: input.postId,
      targetPath,
      deliveryEnabled: deliveryConfig.ready,
    };
  } catch (error) {
    console.error("[Memorica notifications] Post notification intents failed.", {
      postId: input.postId,
      code:
        error && typeof error === "object" && "code" in error
          ? (error as { code?: string }).code || "unavailable"
          : "unavailable",
    });
    return {
      status: "error",
      kind,
      eligibleCount: 0,
      preparedCount: 0,
      targetPath,
      deliveryEnabled: false,
      error: "Notification records could not be prepared. The post was still published.",
    };
  }
}

/**
 * Announcement publishing creates the EventUpdate and its mirrored SocialPost
 * in one transaction. Resolve the mirrored post so the durable intent carries
 * the same stable post permalink that a sign-in redirect preserves.
 */
export async function prepareUpdateNotificationIntents(input: {
  wedding: Pick<WeddingDTO, "id" | "slug">;
  update: Pick<EventUpdateDTO, "id" | "category">;
  eventInformationUpdate?: boolean;
  requested: boolean;
}): Promise<PostNotificationPreparation> {
  const kind = input.eventInformationUpdate === true
    ? "host_update" : notificationKindForUpdateCategory(input.update.category);
  if (!input.requested) {
    return {
      status: "not_requested",
      kind,
      eligibleCount: 0,
      preparedCount: 0,
      targetPath: "",
      deliveryEnabled: false,
    };
  }
  try {
    const feedPost = await prisma.socialPost.findFirst({
      where: {
        sourceUpdateId: input.update.id,
        weddingId: input.wedding.id,
        space: "social",
      },
      select: { id: true },
    });
    if (!feedPost) {
      return {
        status: "error",
        kind,
        eligibleCount: 0,
        preparedCount: 0,
        targetPath: "",
        deliveryEnabled: false,
        error: "Notification records could not be prepared. The post was still published.",
      };
    }
    return preparePostNotificationIntents({
      wedding: input.wedding,
      postId: feedPost.id,
      updateId: input.update.id,
      category: input.update.category,
      eventInformationUpdate: input.eventInformationUpdate === true,
      requested: true,
    });
  } catch (error) {
    console.error("[Memorica notifications] Announcement feed link unavailable.", {
      code:
        error && typeof error === "object" && "code" in error
          ? (error as { code?: string }).code || "unavailable"
          : "unavailable",
    });
    return {
      status: "error",
      kind,
      eligibleCount: 0,
      preparedCount: 0,
      targetPath: "",
      deliveryEnabled: false,
      error: "Notification records could not be prepared. The post was still published.",
    };
  }
}

/**
 * Legacy direct host-update sender. It is no longer called by publishing
 * routes; timeline publishing only prepares intents. The host-update template
 * remains restricted to genuine event-detail changes.
 */
export async function broadcastEventUpdate(params: {
  wedding: WeddingDTO;
  update: EventUpdateDTO;
}): Promise<BroadcastResult> {
  if (notificationKindForUpdateCategory(params.update.category) !== "host_update") {
    return { status: "skipped", reason: "template_not_applicable" };
  }
  const config = whatsappConfig();
  if (!config.updateTemplateValid) {
    return { status: "skipped", reason: "template_not_configured" };
  }
  if (config.missing.length) {
    return { status: "skipped", reason: "sender_not_configured" };
  }

  const published = await prisma.eventUpdate.findFirst({
    where: { id: params.update.id, weddingId: params.wedding.id, publicationStatus: "published" },
    select: { invitationGroupId: true, feedPosts: { where: { status: "approved" }, select: { id: true }, take: 1 } },
  });
  if (!published) return { status: "skipped", reason: "no_recipients" };
  const [feedPost] = published.feedPosts;
  const groupId = published.invitationGroupId;
  const recipients = (await getEligibleUpdateRecipients(params.wedding, undefined, groupId)).slice(0, MAX_BROADCAST_RECIPIENTS);
  if (!recipients.length) {
    return { status: "skipped", reason: "no_recipients" };
  }

  const feedUrl = new URL(
    feedPost ? postPath(params.wedding.slug, feedPost.id) : `/events/${params.wedding.slug}/social`,
    config.origin
  ).toString();

  let attempted = 0;
  let accepted = 0;

  for (let i = 0; i < recipients.length; i += SEND_CONCURRENCY) {
    const chunk = recipients.slice(i, i + SEND_CONCURRENCY);
    await Promise.all(
      chunk.map(async (recipient) => {
        const live = (await getEligibleUpdateRecipients(params.wedding, recipient.guestId, groupId))[0];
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
        const beforeSend = (await getEligibleUpdateRecipients(params.wedding, recipient.guestId, groupId))[0];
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
