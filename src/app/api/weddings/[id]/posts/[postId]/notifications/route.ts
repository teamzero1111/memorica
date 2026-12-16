import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getPostNotificationStatus, NotificationStatusError } from "@/lib/post-notification-status";
export const dynamic = "force-dynamic";
const headers={"Cache-Control":"private, no-store","Vary":"Cookie"};
export async function GET(req:NextRequest,{params}:{params:{id:string;postId:string}}) {
  const user=await getAuthenticatedUserFromCookies();
  if(!user) return NextResponse.json({error:"Sign in to view delivery status."},{status:401,headers});
  try { return NextResponse.json(await getPostNotificationStatus(params.id,params.postId,user.id,req.nextUrl.searchParams.get("cursor") || undefined),{headers}); }
  catch(error) { return NextResponse.json({error:error instanceof NotificationStatusError ? error.message : "Delivery status is temporarily unavailable."},{status:error instanceof NotificationStatusError?error.status:503,headers}); }
}
