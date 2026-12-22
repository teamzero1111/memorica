import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { GuestApprovalError, listGuestApprovals, retryGuestApprovalNotification, reviewGuestApprovals } from "@/lib/guest-approvals";
import { runApprovalNotifications } from "@/lib/whatsapp-approvals";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=120;
const headers={"Cache-Control":"no-store"};
function failure(error:unknown) {
  return NextResponse.json({error:error instanceof GuestApprovalError?error.message:"Joining requests are temporarily unavailable. Please refresh before trying again."},{status:error instanceof GuestApprovalError?error.status:503,headers});
}
export async function GET(_req:NextRequest,{params}:{params:{id:string}}) {
  const user=await getAuthenticatedUserFromCookies();if(!user)return NextResponse.json({error:"Sign in to manage joining requests."},{status:401,headers});
  try{return NextResponse.json(await listGuestApprovals(params.id,user.id),{headers});}catch(error){return failure(error);}
}
export async function POST(req:NextRequest,{params}:{params:{id:string}}) {
  const user=await getAuthenticatedUserFromCookies();if(!user)return NextResponse.json({error:"Sign in to manage joining requests."},{status:401,headers});
  const origin=req.headers.get("origin");
  try { if(origin && new URL(origin).host !== (req.headers.get("host") || req.nextUrl.host)) throw Error(); } catch { return NextResponse.json({error:"Invalid request origin."},{status:403,headers}); }
  try {
    const body=await req.json();
    if(body.action==="retry_notification"){
      // Preparation recovery only: this path never calls the provider sender.
      const retry=await retryGuestApprovalNotification({eventId:params.id,actorId:user.id,guestId:body.guestId});
      return NextResponse.json({...await listGuestApprovals(params.id,user.id),retry},{headers});
    }
    await reviewGuestApprovals({eventId:params.id,actorId:user.id,guestIds:body.guestIds,decision:body.decision,groupsByGuest:body.groupsByGuest});
    // Bound the interactive send work; the private worker drains the durable
    // queue for larger batches. Provider failures never undo the access decision.
    try {if(body.decision!=="assign_group")await runApprovalNotifications(fetch,(body.guestIds as string[]).slice(0,2));}catch{/* Recovery worker handles queued items. */}
    return NextResponse.json(await listGuestApprovals(params.id,user.id),{headers});
  }catch(error){return failure(error);}
}
