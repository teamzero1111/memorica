import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getWeddingAccess, mapWeddingToDTO } from "@/lib/db";
import { isInvitationMediaBlobUrl, readInvitationMediaBlob } from "@/lib/invitation-video-blob";
import { missingEventDetails } from "@/lib/event-setup";
import { MAX_INVITATION_VIDEO_BYTES, videoByteRange } from "@/lib/invitation-video";
import {
  MAX_INVITATION_MUSIC_BYTES,
  MUSIC_UPLOAD_MIME,
} from "@/lib/invitation-music";
import {
  ALLOWED_AUDIO_TYPES,
  ALLOWED_IMAGE_TYPES,
  ALLOWED_MEDIA_TYPES,
  MediaScope,
  detectMediaMime,
  isHeifOrAvif,
  readStoredMediaBytes,
  storeEventMedia,
} from "@/lib/storage";

interface UploadedBlobLike {
  size: number;
  type: string;
  name?: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

function isUploadedFile(value: unknown): value is UploadedBlobLike {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<UploadedBlobLike>;
  return (
    typeof candidate.arrayBuffer === "function" &&
    typeof candidate.size === "number" &&
    typeof candidate.type === "string"
  );
}

export async function upload(req: NextRequest, weddingId: string) {
  const user = await getAuthenticatedUserFromCookies();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const scopeParam = req.nextUrl.searchParams.get("scope") || "setup";
  const scope: MediaScope =
    scopeParam === "social" || scopeParam === "photo" || scopeParam === "receipt" || scopeParam === "music"
      ? scopeParam
      : "setup";

  const access = await getWeddingAccess(weddingId, user.id);
  if (!access.wedding) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 });
  }

  if (scope === "setup" || scope === "receipt" || scope === "music") {
    if (!access.canManage) {
      return NextResponse.json(
        { error: "Only event organizers can upload these files." },
        { status: 403 }
      );
    }
  } else if (!access.canAccessSocial) {
    return NextResponse.json(
      { error: "Only verified guests and organizers can share photos here." },
      { status: 403 }
    );
  }

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 21 * 1024 * 1024) {
    return NextResponse.json({ error: "Maximum file size is 20 MB." }, { status: 413 });
  }

  const formatError =
    scope === "social"
      ? "Choose a JPG, PNG, WebP or GIF photo, or an MP4/WebM video up to 20 MB."
      : scope === "photo" ? "Choose a JPG, PNG, WebP or GIF photo under 20 MB."
      : scope === "music" ? "Choose an MP3 file up to 20 MB."
      : "Choose a JPG, PNG, WebP, GIF or PDF up to 20 MB, or an MP4/WebM video up to 4 MB.";

  try {
    const form = await req.formData();
    const file = form.get("file");
    const allowed: readonly string[] =
      scope === "photo" ? ALLOWED_IMAGE_TYPES : scope === "social"
        ? ALLOWED_MEDIA_TYPES.filter(mime => mime !== "application/pdf")
        : scope === "music" ? ALLOWED_AUDIO_TYPES
        : ALLOWED_MEDIA_TYPES;

    if (!isUploadedFile(file) || !file.size) {
      return NextResponse.json({ error: formatError }, { status: 400 });
    }
    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Maximum file size is 20 MB." },
        { status: 413 }
      );
    }

    const data = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectMediaMime(data);
    if (!detectedMime) {
      const lowerType = file.type.toLowerCase();
      if (lowerType === "video/quicktime" || (data.length >= 12 && data.toString("ascii", 8, 12) === "qt  ")) {
        return NextResponse.json({ error: "Export MOV/iPhone videos as MP4 with H.264 video and AAC audio, up to 4 MB." }, { status: 400 });
      }
      if (
        isHeifOrAvif(data) ||
        lowerType.includes("heic") ||
        lowerType.includes("heif") ||
        lowerType.includes("avif")
      ) {
        return NextResponse.json(
          {
            error:
              "HEIC/AVIF images aren't supported directly. Please export or save your card as JPG, PNG, or PDF.",
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: formatError }, { status: 400 });
    }

    if (!allowed.includes(detectedMime)) {
      return NextResponse.json({ error: formatError }, { status: 400 });
    }
    if (detectedMime.startsWith("video/") && data.length > MAX_INVITATION_VIDEO_BYTES) {
      return NextResponse.json({
        error: scope === "social"
          ? "Videos over 4 MB must use private video storage. Please try again from the feed."
          : "Videos must be 4 MB or smaller. Export a smaller MP4 and try again.",
      }, { status: 413 });
    }
    if (detectedMime === MUSIC_UPLOAD_MIME && data.length > MAX_INVITATION_MUSIC_BYTES) {
      return NextResponse.json({ error: "MP3 files over 4 MB cannot use this upload path. Try again from the Background music section." }, { status: 413 });
    }

    const rawName =
      typeof file.name === "string" && file.name.trim()
        ? file.name.trim()
        : "invitation";

    const asset = await storeEventMedia({
      weddingId: access.wedding.id,
      fileName: rawName,
      mime: detectedMime,
      data,
      scope,
      socialUploaderId: scope === "social" ? user.id : undefined,
    });
    return NextResponse.json({ asset }, { status: 201 });
  } catch (err) {
    console.error("[Memorica Media Upload Error]", err);
    return NextResponse.json(
      { error: "Could not upload this file. Try again." },
      { status: 400 }
    );
  }
}

export async function read(id: string, req?: NextRequest, headOnly = false) {
  const asset = await prisma.eventAsset.findUnique({
    where: { id },
    include: { wedding: true },
  });
  if (!asset) return new NextResponse("Not found", { status: 404 });

  const user = await getAuthenticatedUserFromCookies();
  const access = await getWeddingAccess(asset.weddingId, user?.id);
  const wedding = mapWeddingToDTO(asset.wedding);

  if (asset.scope === "receipt") {
    if (!access.canAccessFinances) {
      return new NextResponse("Not found", { status: 404 });
    }
  } else if (asset.scope === "social" || asset.scope === "photo") {
    if (!access.canAccessSocial) {
      return new NextResponse("Not found", { status: 404 });
    }
    if (asset.scope === "social" && !access.canManage) {
      const posts = await prisma.socialPost.findMany({
        where: { weddingId: asset.weddingId, mediaAssetId: id },
        select: { space: true, invitationGroupId: true, status: true, authorUserId: true },
      });
      const canRead = posts.length ? posts.some((post) => {
        if (post.space === "family") return access.canAccessFamily;
        if (post.invitationGroupId && post.invitationGroupId !== access.invitationGroupId) return false;
        return post.status === "approved" || (post.status === "pending" && post.authorUserId === user?.id);
      }) : asset.socialUploaderId
        ? asset.socialUploaderId === user?.id
        : Boolean(await prisma.sharedPhoto.findFirst({
            where: { weddingId: asset.weddingId, assetId: id }, select: { id: true },
          }));
      if (!canRead) return new NextResponse("Not found", { status: 404 });
    }
  } else {
    const attached =
      wedding.setup.card?.id === id ||
      wedding.setup.photos.some((p) => p.id === id) ||
      wedding.setup.subEvents.some((sub) => sub.card?.id === id) ||
      wedding.setup.music?.asset?.id === id ||
      Boolean(
        await prisma.invitationCard.findFirst({
          where: { weddingId: asset.weddingId, assetId: id },
          select: { id: true },
        })
      );
    if (!access.canManage && (!attached || missingEventDetails(wedding).length)) {
      return new NextResponse("Not found", { status: 404 });
    }
  }

  if (isInvitationMediaBlobUrl(asset.storageUrl)) {
    return readInvitationMediaBlob(
      asset.storageUrl, asset, headOnly ? null : req?.headers.get("range") ?? null, headOnly, req?.signal
    );
  }

  const bytes = await readStoredMediaBytes(asset);
  if (!bytes) return new NextResponse("Not found", { status: 404 });

  if (asset.mime.startsWith("video/") || asset.mime === MUSIC_UPLOAD_MIME || asset.mime === "application/pdf") {
    const headers = new Headers({
      "Content-Type": asset.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
      "Cache-Control": "private, no-store",
      "Accept-Ranges": "bytes",
    });
    const rangeHeader = headOnly ? null : req?.headers.get("range");
    const range = rangeHeader ? videoByteRange(rangeHeader, bytes.byteLength) : null;
    if (rangeHeader && !range) {
      headers.set("Content-Range", `bytes */${bytes.byteLength}`);
      return new NextResponse(null, { status: 416, headers });
    }
    const start = range?.start || 0;
    const end = range?.end ?? bytes.byteLength - 1;
    headers.set("Content-Length", String(end - start + 1));
    if (range) headers.set("Content-Range", `bytes ${start}-${end}/${bytes.byteLength}`);
    if (headOnly) return new NextResponse(null, { headers });
    // Video seeking and the inline PDF viewer use ranges. Stream authorized
    // responses so large existing PDFs do not hit the buffered response limit.
    let offset = start;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset > end) { controller.close(); return; }
        const next = Math.min(offset + 128 * 1024, end + 1);
        controller.enqueue(bytes.subarray(offset, next));
        offset = next;
      },
    });
    return new NextResponse(stream, { status: range ? 206 : 200, headers });
  }

  if (headOnly) return new NextResponse(null, { headers: { "Content-Type": asset.mime, "Content-Length": String(bytes.byteLength), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": asset.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
