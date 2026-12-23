import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { startPostNotificationDelivery } from "@/lib/whatsapp-post-dispatch";
import {
  addSocialComment,
  createSocialPost,
  deleteSocialPost,
  getSocialHubData,
  moderateSocialPost,
  setSocialPostPinned,
  toggleSocialReaction,
  WhatsAppNumberRequiredError,
} from "@/lib/social";
import {
  preparePostNotificationIntents,
  type PostNotificationPreparation,
} from "@/lib/whatsapp-updates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 240;

function hubErrorResponse(err: unknown) {
  if (err instanceof WhatsAppNumberRequiredError) {
    return NextResponse.json(
      {
        error: "Add your WhatsApp number to view the celebration feed.",
        code: "WHATSAPP_NUMBER_REQUIRED",
      },
      { status: 403 }
    );
  }
  const message = err instanceof Error ? err.message : "Unable to load celebration page.";
  const status = message.startsWith("Access denied")
    ? 403
    : message.includes("not found")
    ? 404
    : 400;
  return NextResponse.json(
    { error: message, code: status === 403 ? "FORBIDDEN_NOT_INVITED" : undefined },
    { status }
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to join the celebration social page.", code: "AUTH_REQUIRED" },
      { status: 401 }
    );
  }
  try {
    const rawSubEvent = req.nextUrl.searchParams.get("subEventId");
    const subEventId =
      rawSubEvent === null || rawSubEvent === "all"
        ? undefined
        : rawSubEvent === "overall"
        ? null
        : rawSubEvent;
    const focusPostId = req.nextUrl.searchParams.get("postId");
    const previewGroupId = req.nextUrl.searchParams.get("previewGroupId");
    const data = await getSocialHubData(params.id, user.id, {
      subEventId,
      ...(focusPostId ? { focusPostId } : {}),
      ...(previewGroupId ? { previewGroupId } : {}),
    });
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store", "Vary": "Cookie" } });
  } catch (err) {
    return hubErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    let pendingSubmission = false;
    let notification: PostNotificationPreparation | null = null;
    if (body.action === "comment") {
      await addSocialComment({
        weddingIdOrSlug: params.id,
        postId: String(body.postId || ""),
        authorUserId: user.id,
        content: String(body.content || ""),
      });
    } else if (body.action === "react") {
      await toggleSocialReaction({
        weddingIdOrSlug: params.id,
        postId: String(body.postId || ""),
        userId: user.id,
        emoji: String(body.emoji || ""),
      });
    } else if (body.action === "moderate") {
      await moderateSocialPost({
        weddingIdOrSlug: params.id,
        postId: String(body.postId || ""),
        actorUserId: user.id,
        decision: body.decision === "reject" ? "reject" : "approve",
        invitationGroupId: body.invitationGroupId,
      });
    } else if (body.action === "pin" || body.action === "unpin") {
      await setSocialPostPinned({
        weddingIdOrSlug: params.id,
        postId: String(body.postId || ""),
        actorUserId: user.id,
        pinned: body.action === "pin",
      });
    } else {
      const content = String(body.content || "");
      const wantsNotification = body.notifyWhatsApp === true;
      const access = wantsNotification ? await getWeddingAccess(params.id, user.id) : null;
      const eventInformationUpdate = body.eventInformationUpdate === true;
      if (access?.canManage && eventInformationUpdate && !content.trim()) {
        return NextResponse.json({ error: "Add the event details to send this update on WhatsApp." }, { status: 400 });
      }
      const created = await createSocialPost({
        weddingIdOrSlug: params.id,
        authorUserId: user.id,
        space: "social",
        kind: body.kind,
        content,
        mediaAssetId: body.mediaAssetId || null,
        subEventId: body.subEventId || null,
        invitationGroupId: body.invitationGroupId,
      });
      pendingSubmission = created.status === "pending";
      // Only an organizer's published (approved) post can prepare intents.
      // Guest posts, pending posts, edits, reactions, comments and moderation
      // never enter this branch.
      if (access?.canManage && access.wedding && created.space === "social" && created.status === "approved") {
        notification = await preparePostNotificationIntents({
          wedding: access.wedding,
          postId: created.id,
          requested: true,
          eventInformationUpdate,
        });
        notification.immediateDeliveryStarted = startPostNotificationDelivery(notification);
      }
    }
    const data = await getSocialHubData(params.id, user.id);
    return NextResponse.json(
      { ...data, pendingSubmission, ...(notification ? { notification } : {}) },
      { status: body.action === "pin" || body.action === "unpin" ? 200 : 201 }
    );
  } catch (err) {
    if (err instanceof WhatsAppNumberRequiredError) {
      return NextResponse.json(
        {
          error: "Add your WhatsApp number to post in the celebration feed.",
          code: "WHATSAPP_NUMBER_REQUIRED",
        },
        { status: 403 }
      );
    }
    const message = err instanceof Error ? err.message : "Unable to update social feed.";
    return NextResponse.json(
      { error: message },
      { status: message.startsWith("Forbidden") ? 403 : 400 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const postId = req.nextUrl.searchParams.get("postId") || "";
    await deleteSocialPost({
      weddingIdOrSlug: params.id,
      postId,
      actorUserId: user.id,
    });
    const data = await getSocialHubData(params.id, user.id);
    return NextResponse.json(data);
  } catch (err) {
    return hubErrorResponse(err);
  }
}
