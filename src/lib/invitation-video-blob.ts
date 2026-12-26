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
import {
  MAX_UPLOADED_INVITATION_MUSIC_BYTES,
  MUSIC_UPLOAD_MIME,
} from "@/lib/invitation-music";

const videoPathPrefix = "/memorica/invitation-videos/";
const socialVideoPathPrefix = "/memorica/social-videos/";
const musicPathPrefix = "/memorica/invitation-audio/";
const assetSelect = {
  id: true,
  name: true,
  mime: true,
  weddingId: true,
  storageUrl: true,
  scope: true,
  socialUploaderId: true,
} as const;

export type InvitationBlobMime = InvitationVideoMime | typeof MUSIC_UPLOAD_MIME;

export function invitationVideoBlobToken() {
  return process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN;
}

function uploadPath(
  weddingId: string,
  userId: string,
  id: string,
  mime: InvitationBlobMime,
  scope: "invitation" | "social" = "invitation",
) {
  if (mime === MUSIC_UPLOAD_MIME) {
    return `${musicPathPrefix.slice(1)}${weddingId}/${userId}/${id}/music.mp3`;
  }
  const extension = mime === "video/mp4" ? "mp4" : "webm";
  const prefix = scope === "social" ? socialVideoPathPrefix : videoPathPrefix;
  return `${prefix.slice(1)}${weddingId}/${userId}/${id}/video.${extension}`;
}

function maxBytesFor(mime: InvitationBlobMime) {
  return mime === MUSIC_UPLOAD_MIME
    ? MAX_UPLOADED_INVITATION_MUSIC_BYTES
    : MAX_UPLOADED_INVITATION_VIDEO_BYTES;
}

function isInvitationBlobUrl(value: string | null, prefixes: readonly string[]): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (!prefixes.some((prefix) => url.pathname.startsWith(prefix)) || url.username || url.password) return false;
    if (url.protocol === "https:" && url.hostname.endsWith(".private.blob.vercel-storage.com")) return true;
    const localApi = process.env.VERCEL_BLOB_API_URL;
    return process.env.NODE_ENV === "development" && !!localApi &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.origin === new URL(localApi).origin;
  } catch {
    return false;
  }
}

export function isInvitationMediaBlobUrl(value: string | null): value is string {
  return isInvitationBlobUrl(value, [videoPathPrefix, socialVideoPathPrefix, musicPathPrefix]);
}

export function isInvitationVideoBlobUrl(value: string | null): value is string {
  return isInvitationBlobUrl(value, [videoPathPrefix]);
}

export async function authorizeInvitationMediaBlob(
  token: string,
  weddingId: string,
  userId: string,
  mime: InvitationBlobMime,
  size: number,
) {
  return authorizeMediaBlob(token, weddingId, userId, mime, size, "invitation");
}

export async function authorizeSocialVideoBlob(
  token: string,
  weddingId: string,
  userId: string,
  mime: InvitationVideoMime,
  size: number,
) {
  return authorizeMediaBlob(token, weddingId, userId, mime, size, "social");
}

async function authorizeMediaBlob(
  token: string,
  weddingId: string,
  userId: string,
  mime: InvitationBlobMime,
  size: number,
  scope: "invitation" | "social",
) {
  const id = randomUUID().replaceAll("-", "");
  const pathname = uploadPath(weddingId, userId, id, mime, scope);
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

export async function registerInvitationMediaBlob(
  token: string,
  weddingId: string,
  userId: string,
  id: string,
  mime: InvitationBlobMime,
  name: string,
) {
  return registerMediaBlob(token, weddingId, userId, id, mime, name, "invitation");
}

export async function registerSocialVideoBlob(
  token: string,
  weddingId: string,
  userId: string,
  id: string,
  mime: InvitationVideoMime,
  name: string,
) {
  return registerMediaBlob(token, weddingId, userId, id, mime, name, "social");
}

async function registerMediaBlob(
  token: string,
  weddingId: string,
  userId: string,
  id: string,
  mime: InvitationBlobMime,
  name: string,
  scope: "invitation" | "social",
) {
  const pathname = uploadPath(weddingId, userId, id, mime, scope);
  const blob = await head(pathname, { token }).catch((error: unknown) => {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  });
  if (!blob || blob.pathname !== pathname || !isInvitationMediaBlobUrl(blob.url) ||
      new URL(blob.url).pathname !== `/${pathname}` || blob.contentType !== mime ||
      !Number.isSafeInteger(blob.size) || blob.size < 12 || blob.size > maxBytesFor(mime)) {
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

  const isMusic = mime === MUSIC_UPLOAD_MIME;
  const social = scope === "social";
  const asset = await prisma.eventAsset.upsert({
    where: { id },
    update: {},
    create: {
      id,
      weddingId,
      name: name.replace(/[^\w.\- ()]/g, "_").slice(0, 255) || (isMusic ? "Background music" : "Invitation video"),
      mime,
      scope: social ? "social" : isMusic ? "music" : "setup",
      ...(social ? { socialUploaderId: userId } : {}),
      storageUrl: blob.url,
      data: Buffer.alloc(0),
    },
    select: { ...assetSelect, weddingId: true, storageUrl: true },
  });
  return asset.weddingId === weddingId &&
    asset.storageUrl === blob.url &&
    asset.mime === mime &&
    asset.scope === (social ? "social" : isMusic ? "music" : "setup") &&
    (!social || asset.socialUploaderId === userId)
    ? { id: asset.id, name: asset.name, mime: asset.mime }
    : null;
}

export async function readInvitationMediaBlob(
  url: string,
  asset: { name: string; mime: string },
  rangeHeader: string | null,
  headOnly: boolean,
  signal?: AbortSignal,
) {
  const token = invitationVideoBlobToken();
  const unavailable = asset.mime === MUSIC_UPLOAD_MIME ? "Music unavailable" : "Video unavailable";
  if (!token || !isInvitationMediaBlobUrl(url)) return new Response("Not found", { status: 404 });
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
      return new Response(unavailable, { status: 502 });
    }
    if (contentRange) headers.set("Content-Range", contentRange);
    return new Response(upstream.body, { status: expectedStatus, headers });
  } catch (error) {
    return error instanceof BlobNotFoundError
      ? new Response("Not found", { status: 404 })
      : new Response(unavailable, { status: 502 });
  }
}

// Kept for existing invitation-video callers and tests.
export const authorizeInvitationVideoBlob = authorizeInvitationMediaBlob;
export const registerInvitationVideoBlob = registerInvitationMediaBlob;
export const readInvitationVideoBlob = readInvitationMediaBlob;
