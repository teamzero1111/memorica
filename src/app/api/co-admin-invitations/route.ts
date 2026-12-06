import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { acceptCoAdminInvitation, coAdminInvitationForUser, CoAdminInvitationError } from "@/lib/co-admin-invitations";

export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Sign in with the invited Google account." }, { status: 401 });
  try {
    const body = await req.json();
    const token = typeof body.token === "string" ? body.token : "";
    if (body.action === "accept") return NextResponse.json(await acceptCoAdminInvitation(token, user.id));
    if (body.action !== "preview") return NextResponse.json({ error: "Choose a valid invitation action." }, { status: 400 });
    const invite = await coAdminInvitationForUser(token, user.id);
    return NextResponse.json({ eventTitle: invite.wedding.eventTitle, inviterName: invite.invitedBy.name, accepted: invite.status === "accepted", weddingId: invite.weddingId });
  } catch (error) {
    return NextResponse.json({ error: error instanceof CoAdminInvitationError ? error.message : "Unable to open this invitation. Please try again." }, { status: error instanceof CoAdminInvitationError ? 400 : 500 });
  }
}
