import { normalizeWhatsAppPhone } from "./contact-validation";
import { listGuestApprovals } from "./guest-approvals";
import { prisma } from "./prisma";
import { notificationStartAt } from "./whatsapp-notification-config";
import { sendPayload, whatsappConfig, WhatsAppSendError } from "./whatsapp";
import { recordNotificationRestriction } from "./whatsapp-recipient-restrictions";

const templateName = "memorica_host_guest_approval_pending";
const templateOrigin = "https://memorica-gamma.vercel.app";
const dayMs = 24 * 60 * 60 * 1000;

function configuration() {
  const config = whatsappConfig();
  const startAt = notificationStartAt(process.env.WHATSAPP_HOST_APPROVAL_ALERTS_START_AT ?? "");
  const ready = process.env.WHATSAPP_HOST_APPROVAL_ALERTS_ENABLED === "true" &&
    process.env.WHATSAPP_HOST_APPROVAL_ALERT_TEMPLATE_APPROVED === "true" &&
    config.origin === templateOrigin && Boolean(config.token) &&
    /^\d+$/.test(config.phoneNumberId) && /^v\d+\.\d+$/.test(config.version);
  return ready && startAt ? { ...config, startAt } : null;
}

function templatePayload(phone: string, event: { id: string; eventTitle: string; owner: { name: string } }, count: number) {
  const text = (value: string) => ({ type: "text", text: value.replace(/\s+/g, " ").trim() });
  return {
    messaging_product: "whatsapp",
    to: phone.slice(1),
    type: "template",
    template: {
      name: templateName,
      language: { code: "en_US" },
      components: [
        { type: "body", parameters: [text(event.owner.name.trim() || "Host"), text(event.eventTitle), text(String(count))] },
        { type: "button", sub_type: "url", index: "0", parameters: [
          text(`${encodeURIComponent(event.id)}?tab=guests&filter=waiting`),
        ] },
      ],
    },
  };
}

export async function runHostApprovalAlerts(transport: typeof fetch = fetch) {
  const config = configuration();
  if (!config) return { attempted: 0, accepted: 0 };

  const freshSince = Math.max(config.startAt.getTime(), Date.now() - dayMs);
  const events = await prisma.wedding.findMany({
    where: {
      hostApprovalWhatsApp: { not: null },
      hostApprovalOptedInAt: { not: null },
      owner: { accountStatus: "verified" },
      guests: { some: { rsvpStatus: "yes", accessStatus: "pending", accessRequestedAt: { gte: new Date(freshSince) } } },
    },
    select: {
      id: true, eventTitle: true, ownerUserId: true, hostApprovalWhatsApp: true,
      hostApprovalOptedInAt: true, hostApprovalLastAttemptAt: true,
      owner: { select: { name: true } },
    },
    orderBy: [{ hostApprovalLastAttemptAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
  });

  let attempted = 0;
  let accepted = 0;
  const deadline = Date.now() + 95_000;
  for (const event of events) {
    if (attempted >= 8 || Date.now() >= deadline) break;
    const phone = normalizeWhatsAppPhone(event.hostApprovalWhatsApp);
    if (!phone || !event.hostApprovalOptedInAt) continue;

    const recipient = await prisma.whatsAppRecipientState.findUnique({
      where: { senderPhoneNumberId_recipient: { senderPhoneNumberId: config.phoneNumberId, recipient: phone } },
      select: { optedOut: true },
    });
    if (recipient?.optedOut) continue;

    const eligibleSince = Math.max(freshSince, event.hostApprovalOptedInAt.getTime());
    const { requests } = await listGuestApprovals(event.id, event.ownerUserId);
    const pending = requests.filter(request => request.accessStatus === "pending" && request.rsvpStatus === "yes" &&
      request.requestedAt && Date.parse(request.requestedAt) >= eligibleSince);
    if (!pending.length) continue;
    // While any request from the last alert remains open, batch newer requests with it.
    const lastAttempt = event.hostApprovalLastAttemptAt?.getTime();
    if (lastAttempt !== undefined && pending.some(request => Date.parse(request.requestedAt!) <= lastAttempt)) continue;

    // Claim before calling Meta. An interrupted or ambiguous attempt is never
    // resent for this batch. Concurrent workers and revoked opt-ins fail the claim.
    const claimed = await prisma.wedding.updateMany({
      where: {
        id: event.id, ownerUserId: event.ownerUserId,
        hostApprovalWhatsApp: phone,
        hostApprovalOptedInAt: event.hostApprovalOptedInAt,
        hostApprovalLastAttemptAt: event.hostApprovalLastAttemptAt,
      },
      data: { hostApprovalLastAttemptAt: new Date() },
    });
    if (!claimed.count) continue;
    attempted++;
    try {
      await sendPayload(templatePayload(phone, event, pending.length), config, transport);
      accepted++;
    } catch (error) {
      if (error instanceof WhatsAppSendError) await recordNotificationRestriction(config.phoneNumberId, phone, error.code);
    }
  }
  return { attempted, accepted };
}
