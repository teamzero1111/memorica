import { prisma } from "./prisma";
import { getWeddingAccess } from "./db";
import { accountGuest } from "./guest-access";
import { getEligibleEventRecipients } from "./notification-recipients";
import { approvalMessageConfig, prepareGuestApprovalNotifications, retryGuestApprovalNotification as retryApprovalNotification } from "./whatsapp-approvals";

export class GuestApprovalError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : "unavailable";
}

async function organizer(eventId: string, actorId: string) {
  const access = await getWeddingAccess(eventId, actorId);
  if (!access.canManage || !access.wedding) throw new GuestApprovalError("Only the event owner or a co-admin can review joining requests.", 403);
  return access.wedding;
}

export async function listGuestApprovals(eventId: string, actorId: string) {
  const event = await organizer(eventId, actorId);
  const guests = await prisma.guest.findMany({ where: { weddingId: event.id, linkedUserId: {not:null} }, include: {
    linkedUser: { select: {id:true,name:true,email:true,avatarUrl:true} },
    approvalNotifications: { orderBy: {createdAt:"desc"}, select: {status:true,error:true,approvalVersion:true} },
  }, orderBy: [{accessRequestedAt:"asc"},{createdAt:"asc"}] });
  const memberships = await prisma.eventMembership.findMany({where:{weddingId:event.id}});
  const eligibleIds = new Set((await getEligibleEventRecipients(event.id)).map(row => row.guestId));
  const managed = new Set([event.ownerUserId, ...memberships.filter(m => m.membershipStatus === "active" && ["host","co_admin"].includes(m.role)).map(m => m.userId)]);
  const requests = guests.filter(g => !managed.has(g.linkedUserId!) && g.id === accountGuest(guests, g.linkedUserId!, memberships.find(m => m.userId === g.linkedUserId)?.linkedGuestId)?.id)
    .filter(g => g.accessRequestedAt || g.accessReviewedAt || g.accessStatus === "approved")
    .map(g => {
      const notification = g.approvalNotifications.find(row => row.approvalVersion === g.approvalVersion) || null;
      const notificationEligible = eligibleIds.has(g.id);
      return {id:g.id,name:g.linkedUser!.name,email:g.linkedUser!.email,avatarUrl:g.linkedUser!.avatarUrl,phone:g.phone,
        rsvpStatus:g.rsvpStatus,accessStatus:g.accessStatus,approvalVersion:g.approvalVersion,
        requestedAt:g.accessRequestedAt?.toISOString() || null,
        phoneConflict:Boolean(g.phone && guests.some(other => other.phone === g.phone && other.linkedUserId !== g.linkedUserId)),
        notification,
        notificationEligible,
        notificationNeedsPreparation:g.accessStatus === "approved" && notificationEligible && !notification};
    });
  return {requests,pendingCount:requests.filter(g => g.accessStatus === "pending" && g.rsvpStatus === "yes").length,notificationsConfigured:approvalMessageConfig().ready};
}

export async function reviewGuestApprovals(input: {eventId:string;actorId:string;guestIds:unknown;decision:unknown}) {
  const event = await organizer(input.eventId, input.actorId);
  if (!Array.isArray(input.guestIds) || !input.guestIds.length || input.guestIds.length > 100 || input.guestIds.some(id => typeof id !== "string" || id.length > 100)) throw new GuestApprovalError("Select between 1 and 100 joining requests.");
  if (!["approve","decline","revoke"].includes(String(input.decision))) throw new GuestApprovalError("Choose an approval decision.");
  const ids = Array.from(new Set(input.guestIds as string[])).sort();
  await prisma.$transaction(async tx => {
    // Recheck role inside the transaction, including co-admin revocation.
    const row = await tx.wedding.findUnique({where:{id:event.id}});
    const role = await tx.eventMembership.findUnique({where:{weddingId_userId:{weddingId:event.id,userId:input.actorId}}});
    if (row?.ownerUserId !== input.actorId && !(role?.membershipStatus === "active" && ["host","co_admin"].includes(role.role))) throw new GuestApprovalError("Your organizer access has changed.",403);
    for (const id of ids) {
      const candidate = await tx.guest.findFirst({where:{id,weddingId:event.id}});
      if (!candidate?.linkedUserId) throw new GuestApprovalError("This request is no longer available.",409);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${event.id+":"+candidate.linkedUserId},0))::text`;
      const guest = await tx.guest.findUniqueOrThrow({where:{id}});
      const member = await tx.eventMembership.findUnique({where:{weddingId_userId:{weddingId:event.id,userId:guest.linkedUserId!}}});
      const own = await tx.guest.findMany({where:{weddingId:event.id,linkedUserId:guest.linkedUserId}});
      if (accountGuest(own,guest.linkedUserId!,member?.linkedGuestId)?.id !== id) throw new GuestApprovalError("This guest has a newer RSVP. Refresh before reviewing.",409);
      if (guest.linkedUserId === row?.ownerUserId || (member?.membershipStatus === "active" && ["host","co_admin"].includes(member.role))) throw new GuestApprovalError("Organizer access is managed in the event team.");
      const next = input.decision === "approve" ? "approved" : input.decision === "decline" ? "declined" : "revoked";
      if (guest.accessStatus === next) continue;
      if (next !== "revoked" && guest.rsvpStatus !== "yes") throw new GuestApprovalError("The guest must RSVP Yes before this decision.",409);
      if (next === "declined" && guest.accessStatus === "approved") throw new GuestApprovalError("Use Remove access for an approved guest.");
      const version = guest.approvalVersion + (next === "approved" ? 1 : 0);
      await tx.guest.update({where:{id},data:{accessStatus:next,accessReviewedAt:new Date(),accessReviewedByUserId:input.actorId,approvalVersion:version}});
      if (next === "approved" && member?.membershipStatus !== "active") {
        await tx.eventMembership.upsert({where:{weddingId_userId:{weddingId:event.id,userId:guest.linkedUserId!}},create:{weddingId:event.id,userId:guest.linkedUserId!,role:"guest",linkedGuestId:id},update:{membershipStatus:"active",linkedGuestId:id}});
      }
    }
  },{timeout:45000});

  // Notification cancellation/preparation is intentionally outside the decision
  // transaction. The access decision is already durable, so a notification
  // outage can never roll it back; the unique (guestId, approvalVersion) key
  // keeps repeated or concurrent clicks idempotent.
  try {
    const decided = await prisma.guest.findMany({
      where: { weddingId: event.id, id: { in: ids } },
      select: { id: true, approvalVersion: true, accessStatus: true },
    });
    for (const guest of decided) {
      const approved = guest.accessStatus === "approved";
      try {
        await prisma.guestApprovalNotification.updateMany({
          where: {
            guestId: guest.id,
            status: { in: ["queued", "waiting_configuration"] },
            ...(approved ? { approvalVersion: { lt: guest.approvalVersion } } : {}),
          },
          data: { status: "cancelled", error: "The access decision changed before sending." },
        });
      } catch (error) {
        console.error("[Memorica approvals] Notification cancellation failed.", { code: errorCode(error) });
      }
    }
    const approvedGuests = decided
      .filter((guest) => guest.accessStatus === "approved")
      .map((guest) => ({ id: guest.id, approvalVersion: guest.approvalVersion }));
    if (approvedGuests.length) {
      await prepareGuestApprovalNotifications({ weddingId: event.id, guests: approvedGuests });
    }
  } catch (error) {
    console.error("[Memorica approvals] Post-decision notification step failed.", { code: errorCode(error) });
  }
}
/**
 * Host/co-admin retry for approval-notification preparation only. It never
 * sends a WhatsApp message, never changes access/RSVP/approvalVersion and
 * never resets an existing notification record.
 */
export async function retryGuestApprovalNotification(input: {
  eventId: string;
  actorId: string;
  guestId: unknown;
}) {
  const event = await organizer(input.eventId, input.actorId);
  if (typeof input.guestId !== "string" || !input.guestId || input.guestId.length > 100) {
    throw new GuestApprovalError("Choose an approved guest to prepare a notification for.");
  }
  const guest = await prisma.guest.findFirst({
    where: { id: input.guestId, weddingId: event.id },
    select: { id: true },
  });
  if (!guest) throw new GuestApprovalError("This guest was not found for this event.", 404);
  return retryApprovalNotification({ weddingId: event.id, guestId: guest.id });
}
