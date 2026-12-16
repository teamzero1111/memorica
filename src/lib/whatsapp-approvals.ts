// Server-only approval outbox. Approval never depends on provider availability.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { accountGuest, isEligibleWhatsAppNotificationRecipient } from "./guest-access";
import {
  canonicalRecipientPhone,
  getEligibleEventRecipients,
  normalizeWhatsAppPhone,
} from "./notification-recipients";
import { sendPayload, WhatsAppSendError } from "./whatsapp";
import { notificationStartAt } from "./whatsapp-notification-config";
import { recordNotificationRestriction } from "./whatsapp-recipient-restrictions";

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : "unavailable";
}

export function approvalMessageConfig() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const version = process.env.WHATSAPP_API_VERSION || "v25.0";
  const template = (process.env.WHATSAPP_APPROVAL_TEMPLATE || "").trim();
  const language = process.env.WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE || "en_US";
  const startAt = notificationStartAt();
  let origin = "";
  try { const url = new URL(process.env.MEMORICA_PUBLIC_URL || ""); if (url.protocol === "https:" && !url.username && !url.password && !/^(localhost|127\.|10\.|192\.168\.|\[)/i.test(url.hostname)) origin = url.origin; } catch { /* Not configured. */ }
  return {token,phoneNumberId,version,template,language,origin,startAt,ready:Boolean(startAt && token && /^\d+$/.test(phoneNumberId) && /^v\d+\.0$/.test(version) && /^[a-z0-9_]+$/.test(template) && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language) && origin && process.env.WHATSAPP_APPROVAL_TEMPLATE_APPROVED === "true")};
}

export function approvalPayload(input:{phone:string;name:string;title:string;slug:string;attemptToken:string},config=approvalMessageConfig()) {
  const clean = (value:string) => value.replace(/\s+/g," ").trim();
  return {messaging_product:"whatsapp",to:input.phone.replace(/\D/g,""),type:"template",biz_opaque_callback_data:input.attemptToken,
    template:{name:config.template,language:{code:config.language},components:[
      {type:"body",parameters:[input.name,input.title].map(value => ({type:"text",text:clean(value)}))},
      // Meta must approve the URL prefix https://<site>/events/ and one dynamic
      // suffix. The suffix targets the existing authenticated event route.
      {type:"button",sub_type:"url",index:"0",parameters:[{type:"text",text:encodeURIComponent(input.slug)+"/social"}]},
    ]}};
}

/**
 * Best-effort, idempotent preparation of approval notifications after the
 * access decision has already committed. Uses the same strict recipient rules
 * as timeline notifications; each guest is isolated so one failure cannot
 * undo or hide other approvals. Duplicate/concurrent calls collapse on the
 * unique (guestId, approvalVersion) key.
 */
export async function prepareGuestApprovalNotifications(input: {
  weddingId: string;
  guests: Array<{ id: string; approvalVersion: number }>;
}): Promise<{ prepared: number }> {
  if (!input.guests.length) return { prepared: 0 };
  let eligible;
  try {
    eligible = await getEligibleEventRecipients(input.weddingId);
  } catch (error) {
    console.error("[Memorica approvals] Notification preparation unavailable.", {
      code: errorCode(error),
    });
    return { prepared: 0 };
  }
  const byGuest = new Map(eligible.map((row) => [row.guestId, row]));
  const config = approvalMessageConfig();
  // Recheck the durable access decision so a concurrent decline/revoke cannot
  // leave a fresh notification record behind.
  const currentGuests = await prisma.guest.findMany({
    where: { weddingId: input.weddingId, id: { in: input.guests.map((g) => g.id) } },
    select: { id: true, accessStatus: true, approvalVersion: true },
  });
  const approvedVersions = new Map(
    currentGuests
      .filter((guest) => guest.accessStatus === "approved")
      .map((guest) => [guest.id, guest.approvalVersion])
  );
  let prepared = 0;
  for (const guest of input.guests) {
    const recipient = byGuest.get(guest.id);
    if (!recipient || approvedVersions.get(guest.id) !== guest.approvalVersion) continue;
    try {
      const created = await prisma.guestApprovalNotification.createMany({
        data: [
          {
            guestId: guest.id,
            approvalVersion: guest.approvalVersion,
            recipient: recipient.phone,
            consentAt: recipient.consentAt,
            senderPhoneNumberId: config.phoneNumberId,
            templateName: config.template,
            templateLanguage: config.language,
            status: config.ready ? "queued" : "waiting_configuration",
          },
        ],
        skipDuplicates: true,
      });
      prepared += created.count;
    } catch (error) {
      console.error("[Memorica approvals] Notification preparation failed.", {
        code: errorCode(error),
      });
    }
  }
  return { prepared };
}

export type ApprovalNotificationRetryResult =
  | { status: "prepared"; notificationStatus: string }
  | { status: "already_prepared"; notificationStatus: string }
  | { status: "no_longer_eligible" }
  | { status: "preparation_failed" };

/**
 * Organizer-triggered recovery for an approved guest whose current approval
 * version has no notification record. It only prepares a durable record and
 * never sends a WhatsApp message or changes access, RSVP or approvalVersion.
 * The unique (guestId, approvalVersion) key plus skipDuplicates collapses
 * concurrent retries onto one row; existing records are never reset.
 */
export async function retryGuestApprovalNotification(input: {
  weddingId: string;
  guestId: string;
}): Promise<ApprovalNotificationRetryResult> {
  let guest: { id: string; linkedUserId: string | null; accessStatus: string; approvalVersion: number } | null;
  try {
    guest = await prisma.guest.findFirst({
      where: { id: input.guestId, weddingId: input.weddingId },
      select: { id: true, linkedUserId: true, accessStatus: true, approvalVersion: true },
    });
  } catch (error) {
    console.error("[Memorica approvals] Notification preparation retry unavailable.", {
      code: errorCode(error),
    });
    return { status: "preparation_failed" };
  }
  if (!guest || !guest.linkedUserId || guest.accessStatus !== "approved") {
    return { status: "no_longer_eligible" };
  }
  try {
    const existing = await prisma.guestApprovalNotification.findUnique({
      where: {
        guestId_approvalVersion: {
          guestId: guest.id,
          approvalVersion: guest.approvalVersion,
        },
      },
      select: { status: true },
    });
    if (existing) {
      return { status: "already_prepared", notificationStatus: existing.status };
    }
  } catch (error) {
    console.error("[Memorica approvals] Notification preparation retry failed.", {
      code: errorCode(error),
    });
    return { status: "preparation_failed" };
  }

  let recipient: Awaited<ReturnType<typeof getEligibleEventRecipients>>[number] | undefined;
  try {
    const eligible = await getEligibleEventRecipients(input.weddingId, { guestId: guest.id });
    recipient = eligible[0];
  } catch (error) {
    console.error("[Memorica approvals] Notification preparation retry failed.", {
      code: errorCode(error),
    });
    return { status: "preparation_failed" };
  }
  if (!recipient) return { status: "no_longer_eligible" };

  const config = approvalMessageConfig();
  const preparedStatus = config.ready ? "queued" : "waiting_configuration";
  try {
    // Recheck the durable access decision/version immediately before insert so
    // a concurrent revoke or reapproval cannot leave a stale record behind.
    const current = await prisma.guest.findUnique({
      where: { id: guest.id },
      select: { accessStatus: true, approvalVersion: true },
    });
    if (!current || current.accessStatus !== "approved" || current.approvalVersion !== guest.approvalVersion) {
      return { status: "no_longer_eligible" };
    }
    const created = await prisma.guestApprovalNotification.createMany({
      data: [
        {
          guestId: guest.id,
          approvalVersion: guest.approvalVersion,
          recipient: recipient.phone,
          consentAt: recipient.consentAt,
          senderPhoneNumberId: config.phoneNumberId,
          templateName: config.template,
          templateLanguage: config.language,
          status: preparedStatus,
        },
      ],
      skipDuplicates: true,
    });
    if (created.count === 0) {
      const existing = await prisma.guestApprovalNotification.findUnique({
        where: {
          guestId_approvalVersion: {
            guestId: guest.id,
            approvalVersion: guest.approvalVersion,
          },
        },
        select: { status: true },
      });
      return {
        status: "already_prepared",
        notificationStatus: existing?.status || "unknown",
      };
    }
    return { status: "prepared", notificationStatus: preparedStatus };
  } catch (error) {
    console.error("[Memorica approvals] Notification preparation retry failed.", {
      code: errorCode(error),
    });
    return { status: "preparation_failed" };
  }
}

export async function runApprovalNotifications(transport:typeof fetch=fetch, onlyGuestIds?:string[]) {
  const config = approvalMessageConfig();
  if (!config.ready || !config.startAt) return {checked:0,accepted:0};
  const deadline = Date.now() + 170_000;
  // A crash after claiming a send is ambiguous: never send it automatically twice.
  await prisma.guestApprovalNotification.updateMany({where:{status:"sending",updatedAt:{lt:new Date(Date.now()-5*60*1000)}},data:{status:"unconfirmed",error:"The provider result is unconfirmed. Check delivery before sending again."}});
  const rows = await prisma.guestApprovalNotification.findMany({where:{status:{in:["queued","waiting_configuration"]},...(onlyGuestIds?{guestId:{in:onlyGuestIds}}:{})},orderBy:{createdAt:"asc"},take:25});
  let accepted=0;
  for (const row of rows) {
    if (Date.now() >= deadline) break;
    const token=randomBytes(32).toString("hex");
    const claimed=await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:row.status},data:{status:"sending",attemptToken:token,senderPhoneNumberId:config.phoneNumberId,templateName:config.template,templateLanguage:config.language,error:null}});
    if (!claimed.count) continue;
    const guest=await prisma.guest.findUnique({where:{id:row.guestId},include:{wedding:true,linkedUser:true}});
    const owned=guest?.linkedUserId ? await prisma.guest.findMany({where:{weddingId:guest.weddingId,linkedUserId:guest.linkedUserId}}):[];
    const member=guest?.linkedUserId ? await prisma.eventMembership.findUnique({where:{weddingId_userId:{weddingId:guest.weddingId,userId:guest.linkedUserId}}}):null;
    const optedOut=await prisma.whatsAppRecipientState.findUnique({where:{senderPhoneNumberId_recipient:{senderPhoneNumberId:config.phoneNumberId,recipient:row.recipient}}});
    const recipient = guest?.linkedUser
      ? canonicalRecipientPhone({ guestPhone: guest.phone, accountPhone: guest.linkedUser.whatsappPhone })
      : null;
    const consentPhone = guest ? normalizeWhatsAppPhone(guest.whatsappConsentPhone) : null;
    if (!guest || !guest.linkedUser || row.recipient !== recipient ||
      !isEligibleWhatsAppNotificationRecipient({
        belongsToEvent: guest.weddingId === guest.wedding.id,
        linkedAccountVerified: guest.linkedUser.accountStatus === "verified",
        canonicalGuest: guest.id === accountGuest(owned,guest.linkedUserId!,member?.linkedGuestId)?.id,
        rsvpStatus: guest.rsvpStatus,
        // A revoked membership overrides a previously approved guest record.
        accessStatus: member?.membershipStatus === "revoked" ? "revoked" : guest.accessStatus,
        membershipStatus: member?.membershipStatus ?? null,
        recipient,
        consentAt: guest.whatsappConsentAt,
        consentPhone,
        optedOut: optedOut?.optedOut,
      }) ||
      guest.approvalVersion !== row.approvalVersion || row.createdAt < config.startAt ||
      guest.whatsappConsentAt?.getTime() !== row.consentAt.getTime() ||
      row.createdAt < new Date(Date.now()-7*24*60*60*1000) ||
      (guest.wedding.endDate || guest.wedding.date) < new Date(Date.now()-24*60*60*1000)) {
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:"cancelled",error:"This approval notification is no longer eligible."}}); continue;
    }
    try {
      const messageId=await sendPayload(approvalPayload({phone:row.recipient,name:guest.linkedUser.name,title:guest.wedding.eventTitle,slug:guest.wedding.slug,attemptToken:token},config),config,transport);
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:"accepted",messageId}});accepted++;
    } catch(error) {
      const known=error instanceof WhatsAppSendError;
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:known&&!error.uncertain?"failed":"unconfirmed",error:known?error.message:"The send result could not be confirmed. Check before trying again."}});
      if (known) await recordNotificationRestriction(config.phoneNumberId, row.recipient, error.code);
    }
  }
  return {checked:rows.length,accepted};
}
