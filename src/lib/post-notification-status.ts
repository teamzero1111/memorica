// Server-only organizer views. Never return recipients, errors or delivery counts to guests.
import { prisma } from "./prisma";
import { getWeddingAccess } from "./db";
import { summarizeDeliveries } from "./notification-status";
import { timelineNotificationConfig } from "./whatsapp-notification-config";
export class NotificationStatusError extends Error {
  constructor(message: string, public status = 403) { super(message); }
}
function whereForPosts(eventId: string, posts: {id:string;sourceUpdateId:string|null}[]) {
  return { guest:{weddingId:eventId}, OR:[
    {postId:{in:posts.map(p=>p.id)},post:{weddingId:eventId,space:"social"}},
    {postId:null,updateId:{in:posts.flatMap(p=>p.sourceUpdateId ? [p.sourceUpdateId] : [])},update:{weddingId:eventId}},
  ] };
}
export async function postNotificationSummaries(eventId: string, posts: {id:string;sourceUpdateId:string|null}[]) {
  if (!posts.length) return {};
  const rows = await prisma.whatsAppUpdateNotification.findMany({where:whereForPosts(eventId,posts),select:{postId:true,updateId:true,status:true,updatedAt:true,kind:true}});
  const legacy = new Map(posts.filter(p=>p.sourceUpdateId).map(p=>[p.sourceUpdateId,p.id]));
  const result: Record<string, ReturnType<typeof summarizeDeliveries>> = {};
  for(const post of posts) {
    const group = rows.filter(r=>(r.postId || legacy.get(r.updateId))===post.id);
    if(group.length) result[post.id]=summarizeDeliveries(group,group.every(r=>timelineNotificationConfig(r.kind === "general_post" ? "general_post" : "host_update").ready));
  }
  return result;
}
export async function getPostNotificationStatus(eventId:string,postId:string,actorId:string,cursor?:string) {
  const access = await getWeddingAccess(eventId,actorId);
  if(!access.canManage || !access.wedding) throw new NotificationStatusError("Only an event owner or co-admin can view notification delivery.");
  const post = await prisma.socialPost.findFirst({where:{id:postId,weddingId:access.wedding.id,space:"social"},select:{id:true,sourceUpdateId:true}});
  if(!post) throw new NotificationStatusError("Post not found.",404);
  const where=whereForPosts(access.wedding.id,[post]);
  // A cursor from another event must not be used to navigate this event's data.
  if(cursor && !await prisma.whatsAppUpdateNotification.findFirst({where:{...where,id:cursor},select:{id:true}})) throw new NotificationStatusError("Invalid notification page.",400);
  const [summaries,rows] = await Promise.all([
    postNotificationSummaries(access.wedding.id,[post]),
    prisma.whatsAppUpdateNotification.findMany({where,orderBy:[{createdAt:"asc"},{id:"asc"}],take:51,...(cursor?{cursor:{id:cursor},skip:1}:{}),
      select:{id:true,status:true,error:true,recipient:true,updatedAt:true,guest:{select:{name:true}}}}),
  ]);
  return {summary:summaries[postId] || summarizeDeliveries([],false),recipients:rows.slice(0,50).map(r=>({id:r.id,name:r.guest.name,lastFour:r.recipient.replace(/\D/g,"").slice(-4),status:r.status,error:r.error,updatedAt:r.updatedAt.toISOString()})),nextCursor:rows.length>50?rows[49].id:null};
}
