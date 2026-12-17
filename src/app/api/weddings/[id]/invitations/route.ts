import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { getInvitationLibraryForEvent } from "@/lib/invitations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Sign in to manage invitations." }, { status: 401 });
  const access = await getWeddingAccess(params.id, user.id);
  if (!access.wedding) return NextResponse.json({ error: "Event not found." }, { status: 404 });
  if (!access.canManage) {
    return NextResponse.json({ error: "Only event organizers can manage invitation cards." }, { status: 403 });
  }
  const items = await getInvitationLibraryForEvent({
    id: access.wedding.id,
    eventTitle: access.wedding.eventTitle,
    setup: access.wedding.setup,
  });
  return NextResponse.json(
    { items },
    { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } }
  );
}
