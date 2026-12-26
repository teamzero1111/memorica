import { accountGuest } from "./guest-access";
import { claimSocialAttachment, invitationAudience, invitationGroups, lockGuestGroup, resolvePostingGroup } from "./invitation-groups";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { postNotificationSummaries } from "./post-notification-status";
import { backfillUserWhatsAppPhone, getWeddingAccess } from "./db";
import { getEligibleUpdateRecipients } from "./whatsapp-updates";
import { timelineNotificationConfig } from "./whatsapp-notification-config";
import {
  normalizeGuestGroup,
  SocialReactionId,
  VALID_SOCIAL_REACTIONS,
} from "./format";
import {
  PlannedGuestAttendanceDTO,
  SharedPhotoDTO,
  SocialPostDTO,
  WeddingDTO,
} from "./types";

const EMPTY_REACTIONS: Record<SocialReactionId, number> = {
  like: 0,
};

const LEGACY_REACTION_IDS = new Set(["heart", "party", "blessings", "sparkles"]);

export class WhatsAppNumberRequiredError extends Error {
  constructor() {
    super("WHATSAPP_NUMBER_REQUIRED");
    this.name = "WhatsAppNumberRequiredError";
  }
}

/**
 * A guest counts as having a WhatsApp number on file when they saved one
 * themselves or when a host already added their number to a linked guest
 * record. The latter case backfills User.whatsappPhone (via
 * backfillUserWhatsAppPhone) so the account-level gate stops prompting.
 */
export async function viewerHasWhatsAppNumberOnFile(userId: string): Promise<boolean> {
  const viewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { whatsappPhone: true },
  });
  if (viewer?.whatsappPhone) return true;
  return Boolean(await backfillUserWhatsAppPhone(userId));
}

export interface HubPostOptions {
  subEventId?: string | null;
  status?: "approved" | "pending" | "any";
  includePendingMine?: boolean;
  subEvents?: { id: string; name: string }[];
  focusPostId?: string;
  viewerGroupId?: string | null;
  groupNames?: ReadonlyMap<string, string>;
}

export async function formatSocialPosts(
  weddingId: string,
  space: "social" | "family",
  viewerUserId: string,
  options?: HubPostOptions
): Promise<SocialPostDTO[]> {
  const where: Prisma.SocialPostWhereInput = { weddingId, space };
  if (space === "social") {
    if (options?.viewerGroupId !== undefined) {
      where.AND = [{ OR: invitationAudience(options.viewerGroupId) }];
    }
    if (options?.status === "pending") {
      where.status = "pending";
    } else if (options?.status !== "any") {
      where.OR = [
        { status: "approved" },
        ...(options?.includePendingMine
          ? [{ status: "pending", authorUserId: viewerUserId }]
          : []),
      ];
    }
  }
  if (options?.subEventId !== undefined) {
    where.subEventId = options.subEventId;
  }
  const subEventNames = new Map(
    (options?.subEvents || []).map((s) => [s.id, s.name])
  );

  const rows = await prisma.socialPost.findMany({
    where,
    include: {
      author: { select: { name: true, avatarUrl: true } },
      comments: {
        include: { author: { select: { name: true, avatarUrl: true } } },
        orderBy: { createdAt: "asc" },
      },
      reactions: {
        include: { user: { select: { name: true, avatarUrl: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
    take: 80,
  });

  let focusRow: (typeof rows)[number] | null = null;
  if (
    options?.focusPostId &&
    !rows.some((post) => post.id === options.focusPostId) &&
    (options.subEventId === undefined)
  ) {
    const candidate = await prisma.socialPost.findFirst({
      where: { ...where, id: options.focusPostId },
      include: {
        author: { select: { name: true, avatarUrl: true } },
        comments: {
          include: { author: { select: { name: true, avatarUrl: true } } },
          orderBy: { createdAt: "asc" },
        },
        reactions: {
          include: { user: { select: { name: true, avatarUrl: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    const visible =
      candidate &&
      (options.status === "any" ||
        (options.status === "pending"
          ? candidate.status === "pending"
          : candidate.status === "approved" ||
            (Boolean(options.includePendingMine) &&
              candidate.status === "pending" &&
              candidate.authorUserId === viewerUserId)));
    if (visible) focusRow = candidate;
  }
  const allRows = focusRow ? [focusRow, ...rows] : rows;

  const mediaIds = allRows.flatMap(post => post.mediaAssetId ? [post.mediaAssetId] : []);
  const assets = mediaIds.length ? await prisma.eventAsset.findMany({
    where: { weddingId, id: { in: mediaIds } },
    select: { id: true, mime: true },
  }) : [];
  const mediaTypes = new Map(assets.map(asset => [asset.id, asset.mime]));

  return allRows.map((p) => {
    const seenLikers = new Set<string>();
    const likedBy: SocialPostDTO["likedBy"] = [];
    for (const r of p.reactions) {
      if (seenLikers.has(r.userId)) continue;
      seenLikers.add(r.userId);
      likedBy.push({ userId: r.userId, name: r.user.name, avatarUrl: r.user.avatarUrl });
    }
    const counts: Record<SocialReactionId, number> = {
      ...EMPTY_REACTIONS,
      like: likedBy.length,
    };
    const mine: SocialReactionId[] = seenLikers.has(viewerUserId) ? ["like"] : [];
    return {
      id: p.id,
      weddingId: p.weddingId,
      authorUserId: p.authorUserId,
      authorName: p.author.name,
      authorAvatarUrl: p.author.avatarUrl,
      space: p.space === "family" ? "family" : "social",
      kind: (["moment", "wish", "plan", "photo", "announcement"].includes(p.kind)
        ? p.kind
        : "moment") as SocialPostDTO["kind"],
      content: p.content,
      mediaAssetId: p.mediaAssetId,
      mediaMime: p.mediaAssetId ? mediaTypes.get(p.mediaAssetId) ?? null : null,
      isPinned: p.isPinned,
      status: (["pending", "approved", "rejected"].includes(p.status)
        ? p.status
        : "approved") as SocialPostDTO["status"],
      subEventId: p.subEventId ?? null,
      subEventName: p.subEventId ? subEventNames.get(p.subEventId) || null : null,
      ...(options?.status === "pending" ? { invitationGroupId: p.invitationGroupId } : {}),
      invitationGroupName: p.invitationGroupId ? options?.groupNames?.get(p.invitationGroupId) ?? null : null,
      sourceUpdateId: p.sourceUpdateId ?? null,
      createdAt: p.createdAt.toISOString(),
      reactions: counts,
      myReactions: mine,
      likedBy,
      comments: p.comments.map((c) => ({
        id: c.id,
        postId: c.postId,
        authorUserId: c.authorUserId,
        authorName: c.author.name,
        authorAvatarUrl: c.author.avatarUrl,
        content: c.content,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  });
}

export async function getSocialHubData(
  weddingIdOrSlug: string,
  userId: string,
  options?: { subEventId?: string | null; focusPostId?: string | null; previewGroupId?: string }
): Promise<{
  wedding: WeddingDTO;
  detailedRole: string;
  canManage: boolean;
  canAccessFamily: boolean;
  posts: SocialPostDTO[];
  pendingPosts: SocialPostDTO[];
  subEvents: { id: string; name: string }[];
  invitationGroups: { id: string; name: string; eligibleCount: number }[];
  postingGroupName: string | null;
  needsInvitationGroup: boolean;
  broadcast: {
    templateConfigured: boolean;
    recipientCount: number;
    eligibleCount: number;
    deliveryEnabled: boolean;
    hostUpdateDeliveryEnabled: boolean;
  } | null;
  attendees: PlannedGuestAttendanceDTO[];
  photos: SharedPhotoDTO[];
  stats: {
    confirmedCount: number;
    confirmedHeadcount: number;
    maybeCount: number;
    sharedDatesCount: number;
  };
}> {
  const access = await getWeddingAccess(weddingIdOrSlug, userId);
  if (!access.wedding) throw new Error("Celebration not found.");
  if (!access.canAccessSocial) {
    throw new Error(
      "Access denied: RSVP Yes and host approval are required to open Wedding Circle. Organizers retain their access."
    );
  }

  if (!access.canManage && !(await viewerHasWhatsAppNumberOnFile(userId))) {
    throw new WhatsAppNumberRequiredError();
  }

  const weddingId = access.wedding.id;
  const subEvents = access.wedding.setup.subEvents.map((s) => ({
    id: s.id,
    name: s.name,
  }));
  const groups = await invitationGroups(weddingId);
  const viewerGroupId = access.invitationGroupId ?? null;
  const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
  const requestedGroupId = options?.previewGroupId;
  const previewGroupId = requestedGroupId && groupNames.has(requestedGroupId)
    ? requestedGroupId
    : undefined;
  const visibleSubEvents = access.canManage ? subEvents : [];
  const [posts, pendingPosts, guestRows, photoRows] = await Promise.all([
    formatSocialPosts(weddingId, "social", userId, {
      subEventId: access.canManage ? options?.subEventId : undefined,
      includePendingMine: true,
      viewerGroupId: access.canManage ? previewGroupId : viewerGroupId,
      groupNames: access.canManage ? groupNames : undefined,
      subEvents: visibleSubEvents,
      ...(options?.focusPostId ? { focusPostId: options.focusPostId } : {}),
    }),
    access.canManage
      ? formatSocialPosts(weddingId, "social", userId, {
          status: "pending",
          groupNames,
          subEvents: visibleSubEvents,
        })
      : Promise.resolve<SocialPostDTO[]>([]),
    prisma.guest.findMany({
      where: { weddingId, rsvpStatus: { in: ["yes", "maybe"] }, ...(!access.canManage ? {accessStatus:"approved"} : {}) },
      orderBy: [{ plannedArrival: "asc" }, { name: "asc" }],
    }),
    prisma.sharedPhoto.findMany({
      where: { weddingId },
      include: { uploader: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  // Privacy guard: only expose plannedArrival/plannedDeparture to other guests when sharePlannedDates is true
  const attendees: PlannedGuestAttendanceDTO[] = guestRows.map((g) => {
    const canSeeDates =
      g.sharePlannedDates || access.canManage || g.linkedUserId === userId;
    return {
      id: g.id,
      name: g.name,
      rsvpStatus: g.rsvpStatus as "yes" | "maybe",
      partySize: Math.max(1, g.partySize || 1),
      guestGroup: normalizeGuestGroup(g.guestGroup),
      plannedArrival:
        canSeeDates && g.plannedArrival ? g.plannedArrival.toISOString() : null,
      plannedDeparture:
        canSeeDates && g.plannedDeparture
          ? g.plannedDeparture.toISOString()
          : null,
      rsvpNote: g.rsvpNote,
    };
  });

  const confirmedRows = guestRows.filter((g) => g.rsvpStatus === "yes");
  const stats = {
    confirmedCount: confirmedRows.length,
    confirmedHeadcount: confirmedRows.reduce(
      (sum, g) => sum + Math.max(1, g.partySize || 1),
      0
    ),
    maybeCount: guestRows.filter((g) => g.rsvpStatus === "maybe").length,
    sharedDatesCount: attendees.filter((a) => Boolean(a.plannedArrival)).length,
  };

  const photos: SharedPhotoDTO[] = photoRows.map((p) => ({
    id: p.id,
    weddingId: p.weddingId,
    uploaderUserId: p.uploaderUserId,
    uploaderName: p.uploader.name,
    albumName: p.albumName,
    caption: p.caption,
    assetId: p.assetId,
    createdAt: p.createdAt.toISOString(),
  }));

  let broadcast: {
    templateConfigured: boolean;
    recipientCount: number;
    eligibleCount: number;
    deliveryEnabled: boolean;
    hostUpdateDeliveryEnabled: boolean;
  } | null = null;
  const recipientCounts = new Map<string, number>();
  if (access.canManage) {
    const summaries = await postNotificationSummaries(weddingId, posts);
    for (const post of posts) if (summaries[post.id]) post.notificationDelivery = summaries[post.id];
    const rows = await getEligibleUpdateRecipients(access.wedding);
    for (const row of rows) {
      if (row.invitationGroupId) {
        recipientCounts.set(row.invitationGroupId, (recipientCounts.get(row.invitationGroupId) ?? 0) + 1);
      }
    }
    broadcast = {
      templateConfigured: timelineNotificationConfig("general_post").ready,
      recipientCount: rows.length,
      eligibleCount: rows.length,
      deliveryEnabled: timelineNotificationConfig("general_post").ready,
      hostUpdateDeliveryEnabled: timelineNotificationConfig("host_update").ready,
    };
  }

  return {
    wedding: access.wedding,
    detailedRole: access.detailedRole,
    canManage: access.canManage,
    canAccessFamily: access.canAccessFamily,
    posts,
    pendingPosts,
    subEvents: visibleSubEvents,
    invitationGroups: access.canManage ? groups.map((group) => ({ ...group, eligibleCount: recipientCounts.get(group.id) ?? 0 })) : [],
    postingGroupName: access.canManage && viewerGroupId ? groupNames.get(viewerGroupId) ?? null : null,
    needsInvitationGroup: !access.canManage && groups.length > 0 && !viewerGroupId,
    broadcast,
    attendees,
    photos,
    stats,
  };
}

export async function createSocialPost(params: {
  weddingIdOrSlug: string;
  authorUserId: string;
  space: "social" | "family";
  kind?: "moment" | "wish" | "plan" | "photo";
  content: string;
  mediaAssetId?: string | null;
  subEventId?: string | null;
  invitationGroupId?: unknown;
}): Promise<SocialPostDTO> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.authorUserId
  );
  if (!access.wedding) throw new Error("Celebration not found.");
  if (params.space === "family" && !access.canAccessFamily) {
    throw new Error("Forbidden: Close Family access required.");
  }
  if (params.space === "social" && !access.canAccessSocial) {
    throw new Error("Forbidden: Verified guest access required.");
  }
  if (
    params.space === "social" &&
    !access.canManage &&
    !(await viewerHasWhatsAppNumberOnFile(params.authorUserId))
  ) {
    throw new WhatsAppNumberRequiredError();
  }

  let subEventId: string | null = null;
  if (params.subEventId) {
    if (!access.wedding.setup.subEvents.some((s) => s.id === params.subEventId)) {
      throw new Error("Selected celebration was not found for this event.");
    }
    subEventId = params.subEventId;
  }
  const status: SocialPostDTO["status"] =
    params.space === "social" && !access.canManage ? "pending" : "approved";

  const content = params.content.trim().slice(0, 2000);
  if (!content && !params.mediaAssetId) {
    throw new Error("Write a message or attach a photo to post.");
  }

  const weddingId = access.wedding.id;
  const created = await prisma.$transaction(async (tx) => {
    let guestGroup: string | null | undefined;
    if (params.space === "social" && !access.canManage) {
      await lockGuestGroup(tx, weddingId, params.authorUserId);
      guestGroup = await approvedPostingGroup(tx, weddingId, params.authorUserId);
    }
    const invitationGroupId = params.space === "social"
      ? await resolvePostingGroup(tx, weddingId, params.invitationGroupId, guestGroup)
      : null;
    let mediaAssetId: string | null = null;
    if (params.mediaAssetId) {
      if (params.space === "social") {
        mediaAssetId = await claimSocialAttachment(tx, weddingId, params.mediaAssetId, params.authorUserId);
      } else {
        const asset = await tx.eventAsset.findFirst({
          where: { id: params.mediaAssetId, weddingId, scope: { not: "social" } },
          select: { id: true },
        });
        if (!asset) throw new Error("Attached photo not found for this event.");
        mediaAssetId = asset.id;
      }
    }
    const kind = params.kind && ["moment", "wish", "plan", "photo"].includes(params.kind)
      ? params.kind : mediaAssetId ? "photo" : "moment";

    return tx.socialPost.create({
      data: {
        weddingId,
        authorUserId: params.authorUserId,
        space: params.space,
        kind,
        content: content || "Shared a celebration moment",
        mediaAssetId,
        status,
        subEventId,
        invitationGroupId,
      },
      include: { author: { select: { name: true, avatarUrl: true } } },
    });
  });

  return {
    id: created.id,
    weddingId: created.weddingId,
    authorUserId: created.authorUserId,
    authorName: created.author.name,
    authorAvatarUrl: created.author.avatarUrl,
    space: params.space,
    kind: created.kind as SocialPostDTO["kind"],
    content: created.content,
    mediaAssetId: created.mediaAssetId,
    isPinned: created.isPinned,
    status,
    subEventId,
    subEventName: subEventId
      ? access.wedding.setup.subEvents.find((s) => s.id === subEventId)?.name || null
      : null,
    sourceUpdateId: null,
    createdAt: created.createdAt.toISOString(),
    reactions: { ...EMPTY_REACTIONS },
    myReactions: [],
    likedBy: [],
    comments: [],
  };
}

async function approvedPostingGroup(tx: Prisma.TransactionClient, weddingId: string, userId: string) {
  const [guests, membership] = await Promise.all([
    tx.guest.findMany({ where: { weddingId, linkedUserId: userId } }),
    tx.eventMembership.findUnique({ where: { weddingId_userId: { weddingId, userId } } }),
  ]);
  const guest = accountGuest(guests, userId, membership?.linkedGuestId);
  if (guest?.accessStatus !== "approved" || guest.rsvpStatus !== "yes" || membership?.membershipStatus === "revoked") {
    throw new Error("Forbidden: The guest needs approved access to post.");
  }
  return guest.invitationGroupId;
}

export async function moderateSocialPost(params: {
  weddingIdOrSlug: string;
  postId: string;
  actorUserId: string;
  decision: "approve" | "reject";
  invitationGroupId?: unknown;
}): Promise<void> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.actorUserId
  );
  if (!access.wedding) throw new Error("Celebration not found.");
  if (!access.canManage) {
    throw new Error("Forbidden: Only event organizers can moderate posts.");
  }

  const weddingId = access.wedding.id;
  await prisma.$transaction(async (tx) => {
    const post = await tx.socialPost.findFirst({
      where: { id: params.postId, weddingId, space: "social" },
    });
    if (!post) throw new Error("Post not found.");
    if (post.status !== "pending") throw new Error("This post has already been reviewed.");
    if (params.decision === "approve") {
      await lockGuestGroup(tx, weddingId, post.authorUserId);
      const groupId = await approvedPostingGroup(tx, weddingId, post.authorUserId);
      if (groupId !== post.invitationGroupId) {
        throw new Error("This guest’s group has changed. Ask them to submit the post again.");
      }
      if (groupId && params.invitationGroupId !== groupId) {
        throw new Error("Confirm the guest’s invitation group before approving this post.");
      }
    }
    const changed = await tx.socialPost.updateMany({
      where: { id: post.id, status: "pending" },
      data: { status: params.decision === "approve" ? "approved" : "rejected" },
    });
    if (!changed.count) throw new Error("This post has already been reviewed.");
  });
}

export async function addSocialComment(params: {
  weddingIdOrSlug: string;
  postId: string;
  authorUserId: string;
  content: string;
}): Promise<void> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.authorUserId
  );
  if (!access.wedding) throw new Error("Celebration not found.");

  const post = await prisma.socialPost.findFirst({
    where: { id: params.postId, weddingId: access.wedding.id },
  });
  if (!post) throw new Error("Post not found.");
  if (post.space === "family" && !access.canAccessFamily) {
    throw new Error("Forbidden: Close Family access required.");
  }
  if (post.space === "social" && !access.canAccessSocial) {
    throw new Error("Forbidden: Verified guest access required.");
  }
  if (
    post.space === "social" &&
    post.status !== "approved" &&
    !access.canManage &&
    post.authorUserId !== params.authorUserId
  ) {
    throw new Error("Post not found.");
  }
  if (post.space === "social" && !access.canManage && post.invitationGroupId &&
      post.invitationGroupId !== access.invitationGroupId) {
    throw new Error("Post not found.");
  }
  if (post.status === "rejected" && !access.canManage) {
    throw new Error("Post not found.");
  }

  const content = params.content.trim().slice(0, 1000);
  if (!content) throw new Error("Comment cannot be empty.");

  await prisma.socialComment.create({
    data: {
      postId: post.id,
      authorUserId: params.authorUserId,
      content,
    },
  });
}

export async function toggleSocialReaction(params: {
  weddingIdOrSlug: string;
  postId: string;
  userId: string;
  emoji: string;
}): Promise<void> {
  if (!VALID_SOCIAL_REACTIONS.has(params.emoji) && !LEGACY_REACTION_IDS.has(params.emoji)) {
    throw new Error("Unsupported reaction.");
  }
  const access = await getWeddingAccess(params.weddingIdOrSlug, params.userId);
  if (!access.wedding) throw new Error("Celebration not found.");

  const post = await prisma.socialPost.findFirst({
    where: { id: params.postId, weddingId: access.wedding.id },
  });
  if (!post) throw new Error("Post not found.");
  if (post.space === "family" && !access.canAccessFamily) {
    throw new Error("Forbidden: Close Family access required.");
  }
  if (post.space === "social" && !access.canAccessSocial) {
    throw new Error("Forbidden: Verified guest access required.");
  }
  if (
    post.space === "social" &&
    post.status !== "approved" &&
    !access.canManage &&
    post.authorUserId !== params.userId
  ) {
    throw new Error("Post not found.");
  }
  if (post.space === "social" && !access.canManage && post.invitationGroupId &&
      post.invitationGroupId !== access.invitationGroupId) {
    throw new Error("Post not found.");
  }
  if (post.status === "rejected" && !access.canManage) {
    throw new Error("Post not found.");
  }

  const existing = await prisma.socialReaction.findMany({
    where: { postId: post.id, userId: params.userId },
    select: { id: true },
  });

  if (existing.length > 0) {
    await prisma.socialReaction.deleteMany({
      where: { postId: post.id, userId: params.userId },
    });
  } else {
    await prisma.socialReaction.create({
      data: { postId: post.id, userId: params.userId, emoji: "heart" },
    });
  }
}

export async function setSocialPostPinned(params: {
  weddingIdOrSlug: string;
  postId: string;
  actorUserId: string;
  pinned: boolean;
}): Promise<void> {
  const access = await getWeddingAccess(params.weddingIdOrSlug, params.actorUserId);
  if (!access.wedding) throw new Error("Celebration not found.");
  if (!access.canManage) {
    throw new Error("Forbidden: Only event organizers can pin feed items.");
  }

  const post = await prisma.socialPost.findFirst({
    where: {
      id: params.postId,
      weddingId: access.wedding.id,
      space: "social",
      status: "approved",
    },
    select: { id: true, sourceUpdateId: true },
  });
  if (!post) throw new Error("Post not found.");

  await prisma.$transaction(async (tx) => {
    // Serialize pin changes per event so concurrent requests cannot leave two
    // items pinned. Pinning only changes feed placement, never notifications.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${access.wedding!.id}:pin`}, 0))::text`;
    if (params.pinned) {
      await tx.socialPost.updateMany({
        where: { weddingId: access.wedding!.id, space: "social", isPinned: true, id: { not: post.id } },
        data: { isPinned: false },
      });
      await tx.eventUpdate.updateMany({
        where: { weddingId: access.wedding!.id, isPinned: true },
        data: { isPinned: false },
      });
    }
    await tx.socialPost.update({
      where: { id: post.id },
      data: { isPinned: params.pinned },
    });
    if (post.sourceUpdateId) {
      await tx.eventUpdate.update({
        where: { id: post.sourceUpdateId },
        data: { isPinned: params.pinned },
      });
    }
  }, { timeout: 15000 });
}

export async function deleteSocialPost(params: {
  weddingIdOrSlug: string;
  postId: string;
  actorUserId: string;
}): Promise<void> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.actorUserId
  );
  if (!access.wedding) throw new Error("Celebration not found.");

  const post = await prisma.socialPost.findFirst({
    where: { id: params.postId, weddingId: access.wedding.id },
  });
  if (!post) throw new Error("Post not found.");

  if (post.authorUserId !== params.actorUserId && !access.canManage) {
    throw new Error("You can only delete your own posts.");
  }

  await prisma.socialPost.delete({ where: { id: post.id } });
}

export async function createSharedPhoto(params: {
  weddingIdOrSlug: string;
  uploaderUserId: string;
  assetId: string;
  albumName?: string;
  caption?: string;
}): Promise<SharedPhotoDTO> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.uploaderUserId
  );
  if (!access.wedding || !access.canAccessSocial) {
    throw new Error("Forbidden: Verified guest access required to share photos.");
  }

  const asset = await prisma.eventAsset.findFirst({
    where: { id: params.assetId, weddingId: access.wedding.id, scope: { not: "social" } },
  });
  if (!asset || !asset.mime.startsWith("image/")) {
    throw new Error("Upload a valid photo before saving to the album.");
  }

  const albumName = (params.albumName || "All Memories").trim().slice(0, 80) || "All Memories";
  const caption = params.caption?.trim().slice(0, 500) || null;

  const created = await prisma.sharedPhoto.create({
    data: {
      weddingId: access.wedding.id,
      uploaderUserId: params.uploaderUserId,
      albumName,
      caption,
      assetId: asset.id,
    },
    include: { uploader: { select: { name: true } } },
  });

  return {
    id: created.id,
    weddingId: created.weddingId,
    uploaderUserId: created.uploaderUserId,
    uploaderName: created.uploader.name,
    albumName: created.albumName,
    caption: created.caption,
    assetId: created.assetId,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function deleteSharedPhoto(params: {
  weddingIdOrSlug: string;
  photoId: string;
  actorUserId: string;
}): Promise<void> {
  const access = await getWeddingAccess(
    params.weddingIdOrSlug,
    params.actorUserId
  );
  if (!access.wedding) throw new Error("Celebration not found.");

  const photo = await prisma.sharedPhoto.findFirst({
    where: { id: params.photoId, weddingId: access.wedding.id },
  });
  if (!photo) throw new Error("Photo not found.");
  if (photo.uploaderUserId !== params.actorUserId && !access.canManage) {
    throw new Error("You can only remove photos you uploaded.");
  }

  await prisma.sharedPhoto.delete({ where: { id: photo.id } });
}
