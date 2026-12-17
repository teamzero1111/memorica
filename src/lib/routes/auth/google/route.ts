import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies, SESSION_COOKIE_NAME } from "@/lib/auth";
import { GOOGLE_FLOW_COOKIE, GOOGLE_FLOW_SECONDS, googleConfigured, googleRequestOrigin, googleRedirectUri, newGoogleFlow, safeReturnTo } from "@/lib/google-oauth";
export async function GET(req: NextRequest) {
  const origin = googleRequestOrigin(req);
  const returnTo = safeReturnTo(req.nextUrl.searchParams.get("returnTo"));
  const claimInviteToken = req.nextUrl.searchParams.get("claimInviteToken") || "";
  const chooseAccount = req.nextUrl.searchParams.get("chooseAccount") === "1";
  if (!chooseAccount && req.cookies.has(SESSION_COOKIE_NAME)) {
    try {
      if (await getAuthenticatedUserFromCookies()) {
        const destination = new URL(returnTo, origin);
        if (claimInviteToken) {
          // Continue on the invitation so its existing RSVP flow can verify
          // the guest against this account. A GET never claims the token.
          const slug = destination.pathname === "/"
            ? destination.searchParams.get("rsvpEvent")
            : destination.pathname.match(/^\/(?:invite|events)\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1];
          if (slug && /^[a-zA-Z0-9_-]{1,200}$/.test(slug)) {
            const invitation = new URL(`/invite/${slug}`, origin);
            invitation.searchParams.set("guest", claimInviteToken);
            invitation.searchParams.set("rsvp", "confirm");
            const key = destination.searchParams.get("rsvpInvitation") || destination.searchParams.get("invitation");
            if (key) invitation.searchParams.set("invitation", key);
            return NextResponse.redirect(invitation, {
              headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
            });
          }
        } else {
          return NextResponse.redirect(destination, { headers: { "Cache-Control": "no-store" } });
        }
      }
    } catch {
      return NextResponse.json({ error: "We couldn’t check your session. Please try again." }, {
        status: 503, headers: { "Cache-Control": "no-store" },
      });
    }
  }
  if (!googleConfigured()) return NextResponse.redirect(new URL("/login?notice=google_oauth_unconfigured",origin));
  try {
    const {flow,cookie,challenge} = newGoogleFlow(returnTo, claimInviteToken);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    const params = new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID!,redirect_uri:googleRedirectUri(origin),response_type:"code",scope:"openid email profile",state:flow.state,code_challenge:challenge,code_challenge_method:"S256"});
    if (chooseAccount || claimInviteToken) params.set("prompt", "select_account");
    url.search = params.toString();
    const response = NextResponse.redirect(url);
    response.cookies.set(GOOGLE_FLOW_COOKIE,cookie,{httpOnly:true,secure:req.nextUrl.protocol === "https:",sameSite:"lax",path:"/api/auth/google",maxAge:GOOGLE_FLOW_SECONDS});
    response.headers.set("Cache-Control","no-store");
    return response;
  } catch { return NextResponse.redirect(new URL("/login?notice=google_oauth_unconfigured",origin)); }
}
