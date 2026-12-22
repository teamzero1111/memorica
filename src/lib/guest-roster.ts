import { prisma } from "./prisma";
import { getWeddingAccess } from "./db";
import { accountGuest } from "./guest-access";
import { listGuestApprovals, GuestApprovalError } from "./guest-approvals";
export async function getGuestRoster(eventId:string,actorId:string) {
  const access=await getWeddingAccess(eventId,actorId);
  if(!access.canManage || !access.wedding) throw new GuestApprovalError("Only an event owner or co-admin can view the guest roster.",403);
  const [guests,memberships,approvals]=await Promise.all([
    prisma.guest.findMany({where:{weddingId:access.wedding.id},include:{linkedUser:{select:{name:true,email:true}},addedBy:{select:{name:true}},whatsappInvitations:{orderBy:{updatedAt:"desc"},take:1,select:{status:true,error:true}}},orderBy:[{name:"asc"},{id:"asc"}]}),
    prisma.eventMembership.findMany({where:{weddingId:access.wedding.id}}),
    listGuestApprovals(access.wedding.id,actorId),
  ]);
  const requestMap=new Map(approvals.requests.map(r=>[r.id,r]));
  const managed=new Set([access.wedding.ownerUserId,...memberships.filter(m=>m.membershipStatus==="active" && ["host","co_admin"].includes(m.role)).map(m=>m.userId)]);
  const canonical=guests.filter(g=>!g.linkedUserId || (!managed.has(g.linkedUserId) && accountGuest(guests,g.linkedUserId,memberships.find(m=>m.userId===g.linkedUserId)?.linkedGuestId)?.id===g.id));
  const rows=canonical.map(g=>{
    const request=requestMap.get(g.id);
    const approval=request?.notification;
    const invitation=g.whatsappInvitations[0];
    return {id:g.id,name:g.linkedUser?.name || g.name,email:g.linkedUser?.email || g.email,phone:g.phone,rsvpStatus:g.rsvpStatus,accessStatus:g.accessStatus,
      invitationGroupId:g.invitationGroupId,rsvpInvitationCardId:request?.rsvpInvitationCardId ?? null,rsvpInvitationName:request?.rsvpInvitationName ?? null,
      linked:Boolean(g.linkedUserId),canReview:Boolean(request),phoneConflict:request?.phoneConflict || false,arrival:g.plannedArrival?.toISOString() || null,
      organizerId:g.addedByUserId,organizerName:g.addedBy?.name || (g.linkedUserId ? "Joined via invitation link" : "Added earlier"),
      message:approval?{kind:"approval" as const,...approval}:invitation?{kind:"invitation" as const,...invitation}:null,
      notificationNeedsPreparation:request?.notificationNeedsPreparation || false};
  });
  return {guests:rows,groups:approvals.groups,notificationsConfigured:approvals.notificationsConfigured,pendingCount:approvals.pendingCount};
}
export type GuestRosterData=Awaited<ReturnType<typeof getGuestRoster>>;
