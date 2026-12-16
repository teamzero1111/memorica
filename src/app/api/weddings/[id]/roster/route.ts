import { NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getGuestRoster } from "@/lib/guest-roster";
import { GuestApprovalError } from "@/lib/guest-approvals";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","Vary":"Cookie"};
export async function GET(_req:Request,{params}:{params:{id:string}}) {
  const user=await getAuthenticatedUserFromCookies();
  if(!user) return NextResponse.json({error:"Sign in to view guests."},{status:401,headers});
  try{return NextResponse.json(await getGuestRoster(params.id,user.id),{headers});}
  catch(error){return NextResponse.json({error:error instanceof GuestApprovalError?error.message:"The guest roster is temporarily unavailable."},{status:error instanceof GuestApprovalError?error.status:503,headers});}
}
