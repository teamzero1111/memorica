import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { isInvitationVideoMime, MAX_UPLOADED_INVITATION_VIDEO_BYTES } from "@/lib/invitation-video";
import { viewerHasWhatsAppNumberOnFile } from "@/lib/social";
import {
  authorizeSocialVideoBlob,
  invitationVideoBlobToken,
  registerSocialVideoBlob,
} from "@/lib/invitation-video-blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: NextRequest, weddingId: string, finalize: boolean) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const access = await getWeddingAccess(weddingId, user.id);
  if (!access.wedding) return NextResponse.json({ error: "Event not found." }, { status: 404 });
  if (!access.canAccessSocial) {
    return NextResponse.json({ error: "Only verified guests and organizers can share videos here." }, { status: 403 });
  }
  if (!access.canManage && !(await viewerHasWhatsAppNumberOnFile(user.id))) {
    return NextResponse.json({
      error: "Add your WhatsApp number to post in the celebration feed.",
      code: "WHATSAPP_NUMBER_REQUIRED",
    }, { status: 403 });
  }

  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid video upload." }, { status: 400 });
  }
  const values = body as Record<string, unknown>;
  if (!isInvitationVideoMime(values.mime)) {
    return NextResponse.json({ error: "Choose an MP4 or WebM video." }, { status: 400 });
  }
  const token = invitationVideoBlobToken();
  if (!token) {
    return NextResponse.json({ error: "Videos over 4 MB are unavailable until private video storage is connected." }, { status: 503 });
  }

  try {
    if (finalize) {
      if (typeof values.id !== "string" || !/^[a-f0-9]{32}$/.test(values.id) ||
          typeof values.name !== "string" || !values.name.trim() || values.name.length > 255) {
        return NextResponse.json({ error: "Invalid video upload." }, { status: 400 });
      }
      const asset = await registerSocialVideoBlob(token, weddingId, user.id, values.id, values.mime, values.name);
      return asset
        ? NextResponse.json({ asset }, { status: 201 })
        : NextResponse.json({ error: "The upload could not be verified as an MP4 or WebM video." }, { status: 422 });
    }

    const size = values.size;
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 12 ||
        size > MAX_UPLOADED_INVITATION_VIDEO_BYTES) {
      return NextResponse.json({ error: "Choose a video up to 20 MB." }, { status: 413 });
    }
    const upload = await authorizeSocialVideoBlob(token, weddingId, user.id, values.mime, size);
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
