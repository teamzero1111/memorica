// Keep multipart uploads below the hosting platform's default request limit.
export const MAX_INVITATION_VIDEO_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOADED_INVITATION_VIDEO_BYTES = 20 * 1024 * 1024;
export type InvitationVideoMime = "video/mp4" | "video/webm";

export function isInvitationVideoMime(value: unknown): value is InvitationVideoMime {
  return value === "video/mp4" || value === "video/webm";
}

export const INVITATION_FILE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4,video/webm,.jpg,.jpeg,.png,.webp,.gif,.pdf,.mp4,.webm";

export function isInvitationVideoFile(file: { type: string; name: string }) {
  return file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
}

/** A single HTTP byte range, including open-ended and suffix requests. */
export function videoByteRange(value: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;
  const first = Number(match[1]), last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
  if (!match[1]) return last > 0 ? { start: Math.max(0, size - last), end: size - 1 } : null;
  if (first >= size) return null;
  const end = match[2] ? Math.min(last, size - 1) : size - 1;
  return end >= first ? { start: first, end } : null;
}
