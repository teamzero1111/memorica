import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { deliveryReportingConfig } from "@/lib/whatsapp-delivery";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { invitationOptions, missingEventDetails } from "@/lib/event-setup";
import { prisma } from "@/lib/prisma";
import { validateIdentifier } from "@/lib/contact-validation";
import { sendWhatsAppInvitation, whatsappConfig, whatsappHostAuthorized, WhatsAppSendError, whatsappTestRecipients } from "@/lib/whatsapp";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function accessFor(id:string) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return null;
  const access = await getWeddingAccess(id,user.id);
  return whatsappHostAuthorized(user, access.canManage) && access.wedding ? {user,wedding:access.wedding} : null;
}
export async function GET(req:NextRequest,{params}:{params:{id:string}}) {
  const access = await accessFor(params.id);
  if (!access) return NextResponse.json({error:"A verified event organizer account is required."},{status:403});
  const config = whatsappConfig();
  const connectionReady = !config.missing.length;
  const connectionMissing = config.missing;
  const weddingMissing = config.weddingTemplate ? (access.wedding.eventType !== "Wedding" ? ["a wedding event for the configured template"] : !access.wedding.setup.groomName.trim() || !access.wedding.setup.brideName.trim() ? ["groom and bride names in event details"] : []) : [];
  const missing = Array.from(new Set([...connectionMissing, ...weddingMissing, ...missingEventDetails(access.wedding)]));
  const suffix = req.nextUrl.searchParams.get("recipientLastFour");
  if (suffix && !/^\d{4}$/.test(suffix)) return NextResponse.json({error:"Use the last four digits of the recipient number."},{status:400});
  const rows = await prisma.whatsAppInvitation.findMany({where:{guest:{weddingId:access.wedding.id}},select:{guestId:true,invitationKey:true,status:true,error:true,messageId:true,recipient:true,statusAt:true,createdAt:true,updatedAt:true}});
  const deliveries = rows.map(({recipient,...delivery}) => ({...delivery,recipientLastFour:recipient.replace(/\D/g, "").slice(-4)}));
  const guests = suffix ? await prisma.guest.findMany({where:{weddingId:access.wedding.id,phone:{endsWith:suffix}},select:{id:true,phone:true}}) : [];
  const guestChecks = guests.map(guest => {
    let phoneReady = false;
    try { validateIdentifier(guest.phone || "", "phone"); phoneReady = true; } catch { /* No phone values exposed. */ }
    return {guestId:guest.id,recipientLastFour:suffix,phoneReady};
  });
  return NextResponse.json({eventId:access.wedding.id,eventTitle:access.wedding.eventTitle,organizerEmail:access.user.email,deliveryReportingConfigured:deliveryReportingConfig().configured,testRecipients:whatsappTestRecipients(),weddingTemplate:config.weddingTemplate,connectionReady,connectionMissing,weddingMissing,ready:!missing.length,missing,guestChecks,deliveries},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(req:NextRequest,{params}:{params:{id:string}}) {
  const access = await accessFor(params.id);
  if (!access) return NextResponse.json({error:"A verified event organizer account is required to send invitations."},{status:403});
  const config = whatsappConfig();
  if (config.missing.length) return NextResponse.json({error:"The app’s WhatsApp sender setup is incomplete."},{status:503});
  if (missingEventDetails(access.wedding).length) return NextResponse.json({error:"Complete the event and invitation details first."},{status:400});
  if (config.weddingTemplate && (access.wedding.eventType !== "Wedding" || !access.wedding.setup.groomName.trim() || !access.wedding.setup.brideName.trim())) return NextResponse.json({error:"This template requires a wedding event with groom and bride names saved in event details."},{status:400});
  try {
    const body = await req.json();
    if (body.consentConfirmed !== true || typeof body.guestId !== "string" || typeof body.invitationKey !== "string") return NextResponse.json({error:"Select a guest and invitation, and confirm their permission to receive WhatsApp messages."},{status:400});
    const guest = await prisma.guest.findFirst({where:{id:body.guestId,weddingId:access.wedding.id}});
    const choice = invitationOptions(access.wedding).find(o=>o.key===body.invitationKey);
    if (!guest || !choice) return NextResponse.json({error:"Guest or invitation not found."},{status:404});
    const phone = validateIdentifier(guest.phone || "","phone");
    const url = new URL(`/invite/${access.wedding.slug}`,config.origin);
    url.searchParams.set("guest",guest.inviteToken);url.searchParams.set("invitation",choice.key);
    // Atomic unique reservation prevents a double click or retry from sending twice.
    const attemptToken = randomBytes(32).toString("hex");
    let delivery;
    try {
      delivery = await prisma.whatsAppInvitation.create({data:{guestId:guest.id,invitationKey:choice.key,recipient:phone,consentAt:new Date(),attemptToken}});
    } catch (error) {
      if ((error as {code?:string}).code !== "P2002") throw error;
      const previous = await prisma.whatsAppInvitation.findUnique({where:{guestId_invitationKey:{guestId:guest.id,invitationKey:choice.key}}});
      if (!previous || previous.status !== "failed") return NextResponse.json({error:previous && ["accepted","sent","delivered","read"].includes(previous.status)?"This invitation has already been accepted by WhatsApp. Check its delivery status.":"An earlier send is pending or unconfirmed. Check before sending again."},{status:409});
      if (/code 131050\b/.test(previous.error || "")) return NextResponse.json({error:"This recipient opted out of marketing messages. Do not resend."},{status:409});
      if (/code 131049\b/.test(previous.error || "") && Date.now() - (previous.statusAt || previous.updatedAt).getTime() < 24 * 60 * 60 * 1000) return NextResponse.json({error:"Meta limited this marketing invitation. Wait at least 24 hours after the failure before considering another send."},{status:409});
      const claimed = await prisma.whatsAppInvitation.updateMany({where:{id:previous.id,status:"failed",attemptToken:previous.attemptToken},data:{status:"sending",error:null,messageId:null,statusAt:null,attemptToken,recipient:phone,consentAt:new Date()}});
      if (!claimed.count) return NextResponse.json({error:"Another send is in progress."},{status:409});
      delivery = previous;
    }
    let messageId:string;
    try { messageId = await sendWhatsAppInvitation({phone,name:guest.name,title:choice.title,groomName:access.wedding.setup.groomName,brideName:access.wedding.setup.brideName,url:url.toString(),attemptToken}); }
    catch (error) {
      const known = error instanceof WhatsAppSendError;
      const message = known ? error.message : "The send result could not be confirmed. Check before resending.";
      await prisma.whatsAppInvitation.updateMany({where:{id:delivery.id,attemptToken,status:"sending"},data:{status:known&&!error.uncertain?"failed":"unconfirmed",error:message}});
      return NextResponse.json({error:message},{status:502});
    }
    await prisma.$transaction([
      prisma.whatsAppInvitation.updateMany({where:{id:delivery.id,attemptToken,status:"sending"},data:{status:"accepted",messageId,error:null}}),
      prisma.guest.update({where:{id:guest.id},data:{invitationKey:choice.key,...(guest.invitationStatus==="not_shared"?{invitationStatus:"link_shared"}:{})}}),
    ]);
    return NextResponse.json({status:"accepted",message:"WhatsApp accepted the invitation. Delivery is not yet confirmed."});
  } catch (error) {
    return NextResponse.json({error:error instanceof Error && /country code|phone number/.test(error.message)?error.message:"Could not process this invitation. Refresh the status before retrying."},{status:400});
  }
}
