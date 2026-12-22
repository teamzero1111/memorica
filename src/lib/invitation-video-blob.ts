import { randomUUID } from "node:crypto";
import { BlobNotFoundError, head } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { prisma } from "@/lib/prisma";
import { detectMediaMime } from "@/lib/storage";
import {
  MAX_UPLOADED_INVITATION_VIDEO_BYTES,
  videoByteRange,
  type InvitationVideoMime,
} from "@/lib/invitation-video";

const pathPrefix = "/memorica/invitation-videos/";
const assetSelect = { id: true, name: true, mime: true } as const;

export function invitationVideoBlobToken() {
  return process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN;
}

function uploadPath(weddingId: string, userId: string, id: string, mime: InvitationVideoMime) {
  const extension = mime === "video/mp4" ? "mp4" : "webm";
  return `${pathPrefix.slice(1)}${weddingId}/${userId}/${id}/video.${extension}`;
}

export function isInvitationVideoBlobUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (!url.pathname.startsWith(pathPrefix) || url.username || url.password) return false;
    if (url.protocol === "https:" && url.hostname.endsWith(".private.blob.vercel-storage.com")) return true;
    const localApi = process.env.VERCEL_BLOB_API_URL;
    return process.env.NODE_ENV === "development" && !!localApi &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.origin === new URL(localApi).origin;
  } catch {
    return false;
  }
}

export async function authorizeInvitationVideoBlob(
  token: string,
  weddingId: string,
  userId: string,
  mime: InvitationVideoMime,
  size: number,
) {
  const id = randomUUID().replaceAll("-", "");
  const pathname = uploadPath(weddingId, userId, id, mime);
  const clientToken = await generateClientTokenFromReadWriteToken({
    token,
    pathname,
    allowedContentTypes: [mime],
    maximumSizeInBytes: size,
    validUntil: Date.now() + 15 * 60 * 1000,
    addRandomSuffix: false,
    allowOverwrite: false,
  });
  return { id, pathname, clientToken };
}

export async function registerInvitationVideoBlob(
  token: string,
  weddingId: string,
  userId: string,
  id: string,
  mime: InvitationVideoMime,
  name: string,
) {
  const pathname = uploadPath(weddingId, userId, id, mime);
  const blob = await head(pathname, { token }).catch((error: unknown) => {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  });
  if (!blob || blob.pathname !== pathname || !isInvitationVideoBlobUrl(blob.url) ||
      new URL(blob.url).pathname !== `/${pathname}` || blob.contentType !== mime ||
      !Number.isSafeInteger(blob.size) || blob.size < 12 || blob.size > MAX_UPLOADED_INVITATION_VIDEO_BYTES) {
    return null;
  }

  const prefix = await fetch(blob.url, {
    headers: { Authorization: `Bearer ${token}`, Range: "bytes=0-31" },
    cache: "no-store",
    redirect: "error",
  });
  const reader = prefix.ok ? prefix.body?.getReader() : undefined;
  if (!reader) {
    await prefix.body?.cancel();
    return null;
  }
  const signature = Buffer.alloc(32);
  let length = 0;
  try {
    while (length < signature.length) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = value.subarray(0, signature.length - length);
      signature.set(bytes, length);
      length += bytes.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (detectMediaMime(signature.subarray(0, length)) !== mime) return null;

  const asset = await prisma.eventAsset.upsert({
    where: { id },
    update: {},
    create: {
      id,
      weddingId,
      name: name.replace(/[^\w.\- ()]/g, "_").slice(0, 255) || "Invitation video",
      mime,
      scope: "setup",
      storageUrl: blob.url,
      data: Buffer.alloc(0),
    },
    select: { ...assetSelect, weddingId: true, storageUrl: true },
  });
  return asset.weddingId === weddingId && asset.storageUrl === blob.url && asset.mime === mime
    ? { id: asset.id, name: asset.name, mime: asset.mime }
    : null;
}

export async function readInvitationVideoBlob(
  url: string,
  asset: { name: string; mime: string },
  rangeHeader: string | null,
  headOnly: boolean,
  signal?: AbortSignal,
) {
  const token = invitationVideoBlobToken();
  if (!token || !isInvitationVideoBlobUrl(url)) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": asset.mime,
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
  });
  try {
    // Use the object size to normalize suffix/open-ended ranges and reject multiple ranges.
    const blob = await head(url, { token, abortSignal: signal });
    const range = rangeHeader ? videoByteRange(rangeHeader, blob.size) : null;
    if (rangeHeader && !range) {
      headers.set("Content-Range", `bytes */${blob.size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Length", String(range ? range.end - range.start + 1 : blob.size));
    if (headOnly) return new Response(null, { headers });

    const blobHeaders = new Headers({ Authorization: `Bearer ${token}` });
    if (range) blobHeaders.set("Range", `bytes=${range.start}-${range.end}`);
    const upstream = await fetch(url, { headers: blobHeaders, cache: "no-store", redirect: "error", signal });
    const contentRange = range ? `bytes ${range.start}-${range.end}/${blob.size}` : null;
    const expectedStatus = range ? 206 : 200;
    if (!upstream.body || upstream.status !== expectedStatus ||
        (contentRange && upstream.headers.get("Content-Range") !== contentRange)) {
      await upstream.body?.cancel();
      return new Response("Video unavailable", { status: 502 });
    }
    if (contentRange) headers.set("Content-Range", contentRange);
    return new Response(upstream.body, { status: expectedStatus, headers });
  } catch (error) {
    return error instanceof BlobNotFoundError
      ? new Response("Not found", { status: 404 })
      : new Response("Video unavailable", { status: 502 });
  }
}
