// Server-only. Never persist inbound message bodies, contacts or raw provider errors.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { WhatsAppInvitation, WhatsAppUpdateNotification, GuestApprovalNotification } from "@prisma/client";
import { prisma } from "./prisma";
import { applyInvitationReport } from "./whatsapp-retries";
import { recordNotificationRestriction } from "./whatsapp-recipient-restrictions";

export function deliveryReportingConfig() {
  const appSecret = (process.env.WHATSAPP_APP_SECRET || "").trim();
  const verifyToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "").trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const businessAccountId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "").trim();
  return { appSecret, verifyToken, phoneNumberId, businessAccountId,
    configured: appSecret.length >= 16 && verifyToken.length >= 32 && /^\d+$/.test(phoneNumberId) };
}

export function sameToken(actual: string, expected: string) {
  const left = Buffer.from(actual), right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function validDeliverySignature(body: Buffer, signature: string, secret: string) {
  if (!/^sha256=[a-f0-9]{64}$/.test(signature) || !secret) return false;
  return sameToken(signature.slice(7), createHmac("sha256", secret).update(body).digest("hex"));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
type ReportStatus = "sent" | "delivered" | "read" | "failed";
const predecessors: Record<ReportStatus, string[]> = {
  sent: ["sending", "unconfirmed", "accepted"],
  delivered: ["sending", "unconfirmed", "accepted", "sent", "failed"],
  read: ["sending", "unconfirmed", "accepted", "sent", "delivered", "failed"],
  failed: ["sending", "unconfirmed", "accepted", "sent"],
};
function failureMessage(errors: unknown): string {
  const code = record(array(errors)[0]).code;
  const descriptions: Record<number, string> = {
    131026: "WhatsApp could not deliver to this recipient. Check that their number is active on WhatsApp.",
    131042: "Meta reported a payment issue. Check WhatsApp billing.",
    131049: "Meta limited delivery of this marketing message. Wait at least 24 hours before considering another send.",
    131050: "This recipient has opted out of marketing messages from this business. Do not resend.",
    132015: "Meta paused the message template. Check its status in WhatsApp Manager.",
    132016: "Meta disabled the message template. Check its status in WhatsApp Manager.",
    130429: "Meta limited the sending rate. Check the account before another send.",
  };
  return typeof code === "number" && Number.isSafeInteger(code) && code > 0
    ? `Meta code ${code}: ${descriptions[code] || "WhatsApp reported a delivery failure. Check this code in Meta’s error documentation."}`
    : "WhatsApp reported a delivery failure without an error code.";
}

export async function applyDeliveryReports(payload: unknown) {
  const config = deliveryReportingConfig();
  const root = record(payload);
  if (root.object !== "whatsapp_business_account") return;
  for (const entryValue of array(root.entry)) {
    const entry = record(entryValue);
    if (config.businessAccountId && entry.id !== config.businessAccountId) continue;
    for (const changeValue of array(entry.changes)) {
      const change = record(changeValue), value = record(change.value);
      if (change.field !== "messages" || record(value.metadata).phone_number_id !== config.phoneNumberId) continue;
      for (const statusValue of array(value.statuses)) {
        const item = record(statusValue);
        const messageId = item.id, status = item.status;
        if (typeof messageId !== "string" || messageId.length > 512 || !messageId.startsWith("wamid.") ||
          typeof status !== "string" || !Object.hasOwn(predecessors, status)) continue;
        if (typeof item.timestamp !== "string" || !/^\d{1,12}$/.test(item.timestamp)) continue;
        const statusAt = new Date(Number(item.timestamp) * 1000);
        if (!Number.isFinite(statusAt.getTime())) continue;
        const attemptToken = typeof item.biz_opaque_callback_data === "string" && /^[a-f0-9]{64}$/.test(item.biz_opaque_callback_data) ? item.biz_opaque_callback_data : null;
        const reportStatus = status as ReportStatus;
        const errorCodeValue = record(array(item.errors)[0]).code;
        const errorCode = typeof errorCodeValue === "number" && Number.isSafeInteger(errorCodeValue) && errorCodeValue > 0 ? errorCodeValue : null;
        if (await applyInvitationReport({ messageId, attemptToken, status: reportStatus, statusAt, errorCode,
          error: reportStatus === "failed" ? failureMessage(item.errors) : null })) continue;
        // Compare-and-set prevents concurrent or out-of-order reports from
        // replacing Delivered/Read with Sent/Failed. Retries get a new token.
        // Reports apply to both invitation deliveries and update broadcasts.
        for (let attempt = 0; attempt < 4; attempt++) {
          const or: ({ messageId: string } | { attemptToken: string })[] = attemptToken
            ? [{messageId}, {attemptToken}]
            : [{messageId}];
          const invitation: WhatsAppInvitation | null = await prisma.whatsAppInvitation.findFirst({where:{OR:or}});
          const notification: WhatsAppUpdateNotification | null = invitation
            ? null
            : await prisma.whatsAppUpdateNotification.findFirst({where:{OR:or}});
          const approval = invitation || notification ? null : await prisma.guestApprovalNotification.findFirst({where:{OR:or}});
          const delivery: WhatsAppInvitation | WhatsAppUpdateNotification | GuestApprovalNotification | null = invitation || notification || approval;
          if (!delivery || (attemptToken && delivery.attemptToken !== attemptToken) || (delivery.messageId && delivery.messageId !== messageId) ||
            !predecessors[reportStatus].includes(delivery.status)) break;
          const where = {id:delivery.id,status:delivery.status,messageId:delivery.messageId,attemptToken:delivery.attemptToken};
          const data = {status:reportStatus,messageId,statusAt,error:reportStatus === "failed" ? failureMessage(item.errors) : null};
          // Persist a provider opt-out before advancing the report. If this
          // write fails, Meta's retry can safely apply both changes again.
          if (reportStatus === "failed" && !invitation) await recordNotificationRestriction(config.phoneNumberId, delivery.recipient, errorCode);
          const result = invitation
            ? await prisma.whatsAppInvitation.updateMany({where,data})
            : notification ? await prisma.whatsAppUpdateNotification.updateMany({where,data}) : await prisma.guestApprovalNotification.updateMany({where,data});
          if (result.count) break;
          if (attempt === 3) throw new Error("Concurrent delivery update; retry notification.");
        }
      }
    }
  }
}
