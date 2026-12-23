import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ALL_INVITATION_GROUPS } from "./types";

export function invitationGroups(weddingId: string) {
  return prisma.invitationCard.findMany({
    where: { weddingId },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

export async function resolvePostingGroup(
  tx: Prisma.TransactionClient,
  weddingId: string,
  requested: unknown,
  guestGroup?: string | null
): Promise<string | null> {
  if (guestGroup !== undefined && requested != null && requested !== guestGroup) {
    throw new Error("Forbidden: You can only post to your invitation group.");
  }
  if (guestGroup === undefined && requested === ALL_INVITATION_GROUPS) return null;
  const selected = guestGroup === undefined ? requested : guestGroup;
  if (typeof selected === "string" && selected) {
    const group = await tx.invitationCard.findFirst({
      where: { weddingId, id: selected },
      select: { id: true },
    });
    if (!group) throw new Error("Choose an invitation group for this event.");
    return group.id;
  }
  if (selected != null || await tx.invitationCard.count({ where: { weddingId } })) {
    throw new Error(guestGroup === undefined
      ? "Choose an invitation group before publishing."
      : "Ask the host to assign you to an invitation group before posting.");
  }
  return null;
}

export function invitationAudience(groupId: string | null) {
  return groupId ? [{ invitationGroupId: null }, { invitationGroupId: groupId }] : [{ invitationGroupId: null }];
}

export async function lockGuestGroup(tx: Prisma.TransactionClient, weddingId: string, userId: string) {
  const lockKey = weddingId + ":" + userId;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey},0))::text`;
}

export async function claimSocialAttachment(
  tx: Prisma.TransactionClient,
  weddingId: string,
  assetId: string,
  authorUserId: string
) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"social-asset:" + assetId},0))::text`;
  const asset = await tx.eventAsset.findFirst({
    where: {
      id: assetId, weddingId, scope: "social",
      OR: [{ socialUploaderId: authorUserId }, { socialUploaderId: null }],
    },
    select: { id: true },
  });
  if (!asset || await tx.socialPost.findFirst({ where: { mediaAssetId: assetId }, select: { id: true } })
      || await tx.sharedPhoto.findFirst({ where: { assetId }, select: { id: true } })) {
    throw new Error("Upload a new attachment for this post.");
  }
  return asset.id;
}
