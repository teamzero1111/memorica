import { NextRequest, NextResponse } from "next/server";
import { createDatabaseSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import { upsertVerifiedUser } from "@/lib/db";
import { GOOGLE_FLOW_COOKIE, googleConfigured, googleRequestOrigin, googleRedirectUri, readGoogleFlow, verifiedGoogleProfile } from "@/lib/google-oauth";
export async function GET(req: NextRequest) {
  const origin = googleRequestOrigin(req);
  let response: NextResponse;
  try {
    const flow = readGoogleFlow(req.cookies.get(GOOGLE_FLOW_COOKIE)?.value,req.nextUrl.searchParams.get("state"));
    const code = req.nextUrl.searchParams.get("code");
    if (!code || req.nextUrl.searchParams.has("error") || !googleConfigured()) throw new Error("Google sign-in was not completed.");
    const tokenRes = await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:process.env.GOOGLE_CLIENT_ID!,client_secret:process.env.GOOGLE_CLIENT_SECRET!,redirect_uri:googleRedirectUri(origin),grant_type:"authorization_code",code_verifier:flow.verifier}),signal:AbortSignal.timeout(15000),cache:"no-store"});
    if (!tokenRes.ok) throw new Error("Google sign-in failed.");
    const token = await tokenRes.json();
    if (typeof token.access_token !== "string") throw new Error("Google sign-in failed.");
    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:`Bearer ${token.access_token}`},signal:AbortSignal.timeout(15000),cache:"no-store"});
    if (!userRes.ok) throw new Error("Google sign-in failed.");
    const profile = verifiedGoogleProfile(await userRes.json());
    const {user,claimStatus} = await upsertVerifiedUser({...profile,claimInviteToken:flow.claimInviteToken || undefined});
    const {rawToken,expiresAt} = await createDatabaseSession(user.id);
    const destination = new URL(flow.returnTo,origin);
    if (claimStatus === "already_claimed_by_other") destination.searchParams.set("invite_claim","already_claimed");
    response = NextResponse.redirect(destination);
    response.cookies.set(SESSION_COOKIE_NAME,rawToken,{httpOnly:true,secure:req.nextUrl.protocol === "https:",sameSite:"lax",path:"/",expires:expiresAt});
  } catch { response = NextResponse.redirect(new URL("/login?error=oauth_failed",origin)); }
  response.cookies.set(GOOGLE_FLOW_COOKIE,"",{httpOnly:true,secure:req.nextUrl.protocol === "https:",sameSite:"lax",path:"/api/auth/google",maxAge:0});
  response.headers.set("Cache-Control","no-store");
  return response;
}
