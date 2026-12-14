// Server-only approval outbox. Approval never depends on provider availability.
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { accountGuest, canViewCelebration } from "./guest-access";
import { validPhone } from "./contact-validation";
import { sendPayload, WhatsAppSendError } from "./whatsapp";

export function approvalMessageConfig() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const version = process.env.WHATSAPP_API_VERSION || "v25.0";
  const template = (process.env.WHATSAPP_APPROVAL_TEMPLATE || "").trim();
  const language = process.env.WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE || "en_US";
  let origin = "";
  try { const url = new URL(process.env.MEMORICA_PUBLIC_URL || ""); if (url.protocol === "https:" && !url.username && !url.password && !/^(localhost|127\.|10\.|192\.168\.|\[)/i.test(url.hostname)) origin = url.origin; } catch { /* Not configured. */ }
  return {token,phoneNumberId,version,template,language,origin,ready:Boolean(token && /^\d+$/.test(phoneNumberId) && /^v\d+\.0$/.test(version) && /^[a-z0-9_]+$/.test(template) && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language) && origin && process.env.WHATSAPP_APPROVAL_TEMPLATE_APPROVED === "true")};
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

export async function runApprovalNotifications(transport:typeof fetch=fetch, onlyGuestIds?:string[]) {
  const config = approvalMessageConfig();
  if (!config.ready) return {checked:0,accepted:0};
  // A crash after claiming a send is ambiguous: never send it automatically twice.
  await prisma.guestApprovalNotification.updateMany({where:{status:"sending",updatedAt:{lt:new Date(Date.now()-5*60*1000)}},data:{status:"unconfirmed",error:"The provider result is unconfirmed. Check delivery before sending again."}});
  const rows = await prisma.guestApprovalNotification.findMany({where:{status:{in:["queued","waiting_configuration"]},...(onlyGuestIds?{guestId:{in:onlyGuestIds}}:{})},orderBy:{createdAt:"asc"},take:100});
  let accepted=0;
  for (const row of rows) {
    const token=randomBytes(32).toString("hex");
    const claimed=await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:row.status},data:{status:"sending",attemptToken:token,senderPhoneNumberId:config.phoneNumberId,templateName:config.template,templateLanguage:config.language,error:null}});
    if (!claimed.count) continue;
    const guest=await prisma.guest.findUnique({where:{id:row.guestId},include:{wedding:true,linkedUser:true}});
    const owned=guest?.linkedUserId ? await prisma.guest.findMany({where:{weddingId:guest.weddingId,linkedUserId:guest.linkedUserId}}):[];
    const member=guest?.linkedUserId ? await prisma.eventMembership.findUnique({where:{weddingId_userId:{weddingId:guest.weddingId,userId:guest.linkedUserId}}}):null;
    const optedOut=await prisma.whatsAppRecipientState.findUnique({where:{senderPhoneNumberId_recipient:{senderPhoneNumberId:config.phoneNumberId,recipient:row.recipient}}});
    if (member?.membershipStatus === "revoked" || !guest?.linkedUser || guest.id !== accountGuest(owned,guest.linkedUserId!,member?.linkedGuestId)?.id || !canViewCelebration(false,guest.rsvpStatus,guest.accessStatus) || guest.approvalVersion !== row.approvalVersion ||
      !guest.whatsappConsentAt || guest.whatsappConsentPhone !== row.recipient || guest.phone !== row.recipient || guest.linkedUser.whatsappPhone !== row.recipient || !validPhone(row.recipient) || optedOut?.optedOut ||
      row.createdAt < new Date(Date.now()-7*24*60*60*1000) || (guest.wedding.endDate || guest.wedding.date) < new Date(Date.now()-24*60*60*1000)) {
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:"cancelled",error:"This approval notification is no longer eligible."}}); continue;
    }
    try {
      const messageId=await sendPayload(approvalPayload({phone:row.recipient,name:guest.linkedUser.name,title:guest.wedding.eventTitle,slug:guest.wedding.slug,attemptToken:token},config),config,transport);
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:"accepted",messageId}});accepted++;
    } catch(error) {
      const known=error instanceof WhatsAppSendError;
      await prisma.guestApprovalNotification.updateMany({where:{id:row.id,status:"sending",attemptToken:token},data:{status:known&&!error.uncertain?"failed":"unconfirmed",error:known?error.message:"The send result could not be confirmed. Check before trying again."}});
    }
  }
  return {checked:rows.length,accepted};
}
