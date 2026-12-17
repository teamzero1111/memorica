import { NextRequest, NextResponse } from "next/server";
import { reserveInvitationSend, completeInvitationSend, InvitationRetryError, changeInvitationRetry } from "@/lib/whatsapp-retries";
import { deliveryReportingConfig } from "@/lib/whatsapp-delivery";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { missingEventDetails } from "@/lib/event-setup";
import { resolveInvitationChoiceForEvent } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";
import { validateIdentifier } from "@/lib/contact-validation";
import { whatsappConfig, whatsappHostAuthorized, whatsappTestRecipients } from "@/lib/whatsapp";
import { googleRequestOrigin } from "@/lib/google-oauth";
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
  const rows = await prisma.whatsAppInvitation.findMany({where:{guest:{weddingId:access.wedding.id}},select:{id:true,guestId:true,invitationKey:true,status:true,error:true,errorCode:true,messageId:true,recipient:true,statusAt:true,createdAt:true,updatedAt:true,autoRetryEnabled:true,retryCount:true,nextRetryAt:true,retryStoppedReason:true}});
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
    const choice = await resolveInvitationChoiceForEvent(access.wedding, body.invitationKey);
    if (!guest || !choice) return NextResponse.json({error:"Guest or invitation not found."},{status:404});
    const phone = validateIdentifier(guest.phone || "","phone");
    const url = new URL(`/invite/${access.wedding.slug}`,config.origin);
    url.searchParams.set("guest",guest.inviteToken);url.searchParams.set("invitation",choice.key);
    const reserved = await reserveInvitationSend({ guestId: guest.id, invitationKey: choice.key, recipient: phone, actorId: access.user.id, autoRetry: body.autoRetryEnabled === true });
    if (reserved.queued) return NextResponse.json({ status: "retry_scheduled", message: "Memorica queued this invitation until the recipient’s waiting period ends." }, { status: 202 });
    return NextResponse.json(await completeInvitationSend(reserved.delivery, {phone,name:guest.name,title:choice.title,groomName:access.wedding.setup.groomName,brideName:access.wedding.setup.brideName,url:url.toString()}));
  } catch (error) {
    if (error instanceof InvitationRetryError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({error:error instanceof Error && /country code|phone number/.test(error.message)?error.message:"Could not process this invitation. Refresh the status before retrying."},{status:400});
  }
}

export async function PATCH(req: NextRequest, {params}: {params:{id:string}}) {
  if (req.headers.get("origin") !== googleRequestOrigin(req)) return NextResponse.json({error:"Open the event in Memorica first."},{status:403});
  const access = await accessFor(params.id);
  if (!access) return NextResponse.json({error:"A verified event organizer account is required."},{status:403});
  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || !("deliveryId" in body) || typeof body.deliveryId !== "string" || !("enabled" in body) || typeof body.enabled !== "boolean") return NextResponse.json({error:"Choose an invitation retry action."},{status:400});
    const row = await prisma.whatsAppInvitation.findFirst({where:{id:body.deliveryId,guest:{weddingId:access.wedding.id}}});
    if (!row) return NextResponse.json({error:"Invitation not found."},{status:404});
    await changeInvitationRetry(row.id, access.user.id, body.enabled);
    return NextResponse.json({updated:true},{headers:{"Cache-Control":"private, no-store"}});
  } catch (cause) {
    return NextResponse.json({error:cause instanceof InvitationRetryError ? cause.message : "Could not update the retry. Refresh and try again."},{status:cause instanceof InvitationRetryError ? cause.status : 400});
  }
}
