import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { isInvitationVideoMime, MAX_UPLOADED_INVITATION_VIDEO_BYTES } from "@/lib/invitation-video";
import {
  authorizeInvitationVideoBlob,
  invitationVideoBlobToken,
  registerInvitationVideoBlob,
} from "@/lib/invitation-video-blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: NextRequest, weddingId: string, finalize: boolean) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const access = await getWeddingAccess(weddingId, user.id);
  if (!access.wedding) return NextResponse.json({ error: "Event not found." }, { status: 404 });
  if (!access.canManage) return NextResponse.json({ error: "Only event organizers can upload invitation videos." }, { status: 403 });

  const body = await req.json().catch(() => null);
  if (!isInvitationVideoMime(body?.mime)) {
    return NextResponse.json({ error: "Choose an MP4 or WebM video." }, { status: 400 });
  }
  const token = invitationVideoBlobToken();
  if (!token) {
    return NextResponse.json({ error: "Uploads over 4 MB are unavailable until private video storage is connected." }, { status: 503 });
  }

  try {
    if (finalize) {
      if (typeof body.id !== "string" || !/^[a-f0-9]{32}$/.test(body.id) ||
          typeof body.name !== "string" || !body.name.trim() || body.name.length > 255) {
        return NextResponse.json({ error: "Invalid invitation upload." }, { status: 400 });
      }
      const asset = await registerInvitationVideoBlob(token, weddingId, user.id, body.id, body.mime, body.name);
      return asset
        ? NextResponse.json({ asset }, { status: 201 })
        : NextResponse.json({ error: "The upload could not be verified as an MP4 or WebM video." }, { status: 422 });
    }

    if (!Number.isSafeInteger(body.size) || body.size < 12 || body.size > MAX_UPLOADED_INVITATION_VIDEO_BYTES) {
      return NextResponse.json({ error: "Choose an invitation video up to 20 MB." }, { status: 413 });
    }
    const upload = await authorizeInvitationVideoBlob(token, weddingId, user.id, body.mime, body.size);
    return NextResponse.json(upload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Private video storage is unavailable. Try again shortly." }, { status: 503 });
  }
}

export function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return handle(req, params.id, false);
}

export function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return handle(req, params.id, true);
}
