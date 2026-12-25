import { hostApprovalSettingsUpdate } from "./host-approval-settings";
import { claimSocialAttachment, resolvePostingGroup } from "./invitation-groups";
import { contactValues } from "./contact-import";
import { validPhone } from "./contact-validation";
import { accountGuest, canViewCelebration } from "./guest-access";
import { parseEventSetup, normalizeEventSetup, EVENT_TYPES, missingEventDetails, validateSubEventDates, type EventSetup } from "./event-setup";
import { planInvitationLibrary, resolveInvitationChoiceForEvent } from "./invitations";
import { normalizeEventMood, normalizeGuestGroup } from "./format";
import crypto from "crypto";
import { Guest, Wedding, User, EventUpdate, AnalyticsEvent, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  AccountStatus,
  AnalyticsEventDTO,
  AnalyticsEventType,
  EventAccessRole,
  EventUpdateDTO,
  GuestConflictDTO,
  GuestDTO,
  GuestSource,
  InvitationStatus,
  PublicationStatus,
  RsvpStatus,
  UpdateCategory,
  UserDTO,
  WeddingDTO,
} from "./types";

export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  if (!digits) return null;
  const onlyNums = digits.replace(/\D/g, "");
  if (onlyNums.length === 10) {
    return `+91${onlyNums}`;
  }
  if (onlyNums.length > 10) {
    return `+${onlyNums}`;
  }
  return onlyNums.length >= 7 ? onlyNums : null;
}

export function phonesMatch(a?: string | null, b?: string | null): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const digitsA = na.replace(/\D/g, "");
  const digitsB = nb.replace(/\D/g, "");
  if (digitsA.length >= 10 && digitsB.length >= 10) {
    return digitsA.slice(-10) === digitsB.slice(-10);
  }
  return false;
}

export function emailsMatch(a?: string | null, b?: string | null): boolean {
  const ea = normalizeEmail(a);
  const eb = normalizeEmail(b);
  if (!ea || !eb) return false;
  return ea === eb;
}

export function mapUserToDTO(u: User): UserDTO {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    whatsappPhone: u.whatsappPhone,
    whatsappUpdatesOptIn: Boolean(u.whatsappConsentAt),
    avatarUrl: u.avatarUrl,
    googleSub: u.googleSub,
    accountStatus: (u.accountStatus as AccountStatus) || "verified",
    onboardingCompleted: u.onboardingCompleted,
    createdAt: u.createdAt.toISOString(),
  };
}

export function mapWeddingToDTO(w: Wedding): WeddingDTO {
  return {
    id: w.id,
    slug: w.slug,
    eventType: w.eventType,
    otherEventType: w.otherEventType,
    moodTheme: normalizeEventMood(w.moodTheme),
    setup: parseEventSetup(w.setupDetails),
    ownerUserId: w.ownerUserId,
    eventTitle: w.eventTitle,
    coupleNames: w.coupleNames,
    date: w.date.toISOString(),
    endDate: w.endDate ? w.endDate.toISOString() : null,
    venue: w.venue,
    description: w.description,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
  };
}

export function mapGuestToDTO(g: Guest & { addedBy?: { name: string } | null }): GuestDTO {
  const conflict: GuestConflictDTO | null =
    g.hasConflict && g.conflictReason
      ? {
          reason: g.conflictReason,
          incomingName: g.conflictIncomingName || g.name,
          incomingEmail: g.conflictIncomingEmail,
          incomingPhone: g.conflictIncomingPhone,
          incomingRsvpStatus: (g.conflictIncomingRsvp as RsvpStatus) || "yes",
          incomingNote: g.conflictIncomingNote,
          duplicateOfGuestId: g.conflictDuplicateGuestId,
        }
      : null;

  return {
    id: g.id,
    weddingId: g.weddingId,
    invitationKey: g.invitationKey,
    name: g.name,
    email: g.email,
    phone: g.phone,
    guestGroup: normalizeGuestGroup(g.guestGroup),
    partySize: Math.max(1, g.partySize || 1),
    inviteToken: g.inviteToken,
    invitationStatus: g.invitationStatus as InvitationStatus,
    rsvpStatus: g.rsvpStatus as RsvpStatus,
    accessStatus: g.accessStatus as GuestDTO["accessStatus"],
    accessRequestedAt: g.accessRequestedAt?.toISOString() || null,
    whatsappApprovalOptIn: Boolean(g.whatsappConsentAt && g.whatsappConsentPhone === g.phone),
    rsvpNote: g.rsvpNote,
    rsvpUpdatedAt: g.rsvpUpdatedAt ? g.rsvpUpdatedAt.toISOString() : null,
    plannedArrival: g.plannedArrival ? g.plannedArrival.toISOString() : null,
    plannedDeparture: g.plannedDeparture ? g.plannedDeparture.toISOString() : null,
    sharePlannedDates: g.sharePlannedDates,
    linkedUserId: g.linkedUserId,
    source: g.source as GuestSource,
    addedByUserId: g.addedByUserId,
    addedByName: g.addedBy?.name || null,
    hasConflict: g.hasConflict,
    conflict,
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.toISOString(),
  };
}

export function mapUpdateToDTO(
  u: EventUpdate & { author?: { name: string } | null }
): EventUpdateDTO {
  return {
    id: u.id,
    weddingId: u.weddingId,
    authorUserId: u.authorUserId,
    authorName: u.author?.name ? `${u.author.name}` : "Event Host",
    textContent: u.textContent,
    category: u.category as UpdateCategory,
    isPinned: u.isPinned,
    publicationStatus: u.publicationStatus as PublicationStatus,
    subEventId: u.subEventId ?? null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

export function mapAnalyticsToDTO(a: AnalyticsEvent): AnalyticsEventDTO {
  let metadata: Record<string, string | number | boolean> = {};
  if (a.metadataJson) {
    try {
      metadata = JSON.parse(a.metadataJson);
    } catch {
      metadata = {};
    }
  }
  return {
    id: a.id,
    weddingId: a.weddingId,
    eventType: a.eventType as AnalyticsEventType,
    actorRole: a.actorRole as "host" | "guest" | "anonymous",
    summary: a.summary,
    metadata,
    createdAt: a.createdAt.toISOString(),
  };
}

/**
 * Privacy-conscious analytics logger (FR-09).
 * Strips raw address books, verification codes, tokens, and unnecessary PII before persisting.
 */
export async function trackAnalyticsEvent(params: {
  weddingId?: string | null;
  eventType: AnalyticsEventType;
  actorRole: "host" | "guest" | "anonymous";
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}): Promise<AnalyticsEventDTO> {
  const safeMetadata: Record<string, string | number | boolean> = {};
  if (params.metadata) {
    const forbiddenKeys = new Set([
      "email",
      "phone",
      "addressBook",
      "contacts",
      "token",
      "inviteToken",
      "otp",
      "code",
      "password",
    ]);
    for (const [k, v] of Object.entries(params.metadata)) {
      if (!forbiddenKeys.has(k)) {
        safeMetadata[k] = v;
      }
    }
  }

  const created = await prisma.analyticsEvent.create({
    data: {
      weddingId: params.weddingId || null,
      eventType: params.eventType,
      actorRole: params.actorRole,
      summary: params.summary,
      metadataJson: JSON.stringify(safeMetadata),
    },
  });

  return mapAnalyticsToDTO(created);
}

export type InviteClaimStatus = "linked" | "already_claimed_by_other";

export interface GuestLinkResult {
  newlyLinkedWeddings: string[];
  claimStatus: InviteClaimStatus | null;
}

export class InviteClaimConflictError extends Error {
  readonly code = "invite_claimed";

  constructor(
    message = "This personal invitation is already linked to another Google account. Sign in with the account used to claim it, or ask the host to reset the invitation link."
  ) {
    super(message);
    this.name = "InviteClaimConflictError";
  }
}

/**
 * Links an authenticated User to any matching Guest records across all weddings
 * by verified email, verified phone, or claimed inviteToken (FR-05 & FR-06).
 *
 * A personal invitation can only be claimed once: the first verified account to
 * claim it (via the invite token or a matching verified email/phone) binds the
 * guest record. Later sign-ins from other accounts never overwrite that binding.
 */
export async function linkUserToMatchingGuestRecords(
  user: User,
  claimInviteToken?: string
): Promise<GuestLinkResult> {
  const allCandidateGuests = await prisma.guest.findMany({
    where: {
      OR: [
        ...(user.email ? [{ email: user.email }] : []),
        ...(claimInviteToken ? [{ inviteToken: claimInviteToken }] : []),
        ...(user.phone ? [{ phone: { not: null } }] : []),
      ],
    },
  });

  const newlyLinkedWeddings: string[] = [];
  let claimStatus: InviteClaimStatus | null = null;

  for (const guest of allCandidateGuests) {
    const matchedByToken =
      Boolean(claimInviteToken) && guest.inviteToken === claimInviteToken;
    const matchedByEmail =
      Boolean(user.email) && emailsMatch(guest.email, user.email);
    const matchedByPhone =
      Boolean(user.phone) && phonesMatch(guest.phone, user.phone);

    if (!matchedByToken && !matchedByEmail && !matchedByPhone) {
      continue;
    }

    const wasAlreadyLinked = guest.linkedUserId === user.id;

    // Atomic first-claim-wins: only link if the guest is still unclaimed or
    // already belongs to this same account.
    const claim = await prisma.guest.updateMany({
      where: {
        id: guest.id,
        OR: [{ linkedUserId: null }, { linkedUserId: user.id }],
      },
      data: {
        linkedUserId: user.id,
        email: guest.email || user.email,
        phone: guest.phone || user.phone,
      },
    });

    if (claim.count === 0) {
      if (matchedByToken) claimStatus = "already_claimed_by_other";
      continue;
    }

    if (matchedByToken) claimStatus = "linked";

    await prisma.eventMembership.upsert({
      where: {
        weddingId_userId: {
          weddingId: guest.weddingId,
          userId: user.id,
        },
      },
      create: {
        weddingId: guest.weddingId,
        userId: user.id,
        role: "guest",
        membershipStatus: "active",
        linkedGuestId: guest.id,
      },
      update: {
        linkedGuestId: guest.id,
      },
    });

    if (!wasAlreadyLinked) {
      newlyLinkedWeddings.push(guest.weddingId);
      await trackAnalyticsEvent({
        weddingId: guest.weddingId,
        eventType: "guest_registration_completed",
        actorRole: "guest",
        summary: "Guest registered and verified account to access wedding updates",
        metadata: {
          matchedBy: matchedByToken
            ? "invite_token"
            : matchedByEmail
            ? "email"
            : "phone",
        },
      });
    }
  }

  // Also claim any pending Co-Admin or Close Family role invites matching this verified user
  const pendingInvites = await prisma.eventRoleInvite.findMany({
    where: { status: "pending", requiresAcceptance: false },
  });
  const rank: Record<string, number> = {
    guest: 1,
    close_family: 2,
    co_admin: 3,
    host: 4,
    owner: 4,
  };
  for (const invite of pendingInvites) {
    const matched =
      (user.email && emailsMatch(invite.email, user.email)) ||
      (user.phone && phonesMatch(invite.phone, user.phone));
    if (!matched) continue;
    const existingMembership = await prisma.eventMembership.findUnique({
      where: {
        weddingId_userId: { weddingId: invite.weddingId, userId: user.id },
      },
    });
    const nextRole =
      existingMembership &&
      existingMembership.membershipStatus === "active" &&
      (rank[existingMembership.role] || 0) >= (rank[invite.role] || 0)
        ? existingMembership.role
        : invite.role;
    await prisma.eventMembership.upsert({
      where: {
        weddingId_userId: { weddingId: invite.weddingId, userId: user.id },
      },
      create: {
        weddingId: invite.weddingId,
        userId: user.id,
        role: nextRole,
        membershipStatus: "active",
      },
      update: {
        role: nextRole,
        membershipStatus: "active",
      },
    });
    await prisma.eventRoleInvite.update({
      where: { id: invite.id },
      data: { status: "accepted" },
    });
    if (!newlyLinkedWeddings.includes(invite.weddingId)) {
      newlyLinkedWeddings.push(invite.weddingId);
    }
  }

  await backfillUserWhatsAppPhone(user.id).catch(() => undefined);

  return { newlyLinkedWeddings, claimStatus };
}

/**
 * Upserts a verified user (via Google OAuth or Email/Phone OTP) and links their invitations.
 */
export async function upsertVerifiedUser(params: {
  name?: string;
  email?: string | null;
  phone?: string | null;
  googleSub?: string | null;
  avatarUrl?: string | null;
  claimInviteToken?: string;
}): Promise<{
  user: UserDTO;
  newlyLinkedWeddings: string[];
  claimStatus: InviteClaimStatus | null;
}> {
  const cleanEmail = normalizeEmail(params.email);
  const cleanPhone = normalizePhone(params.phone);

  if (!cleanEmail && !cleanPhone) {
    throw new Error("A valid email address or phone number is required.");
  }

  let existingUser: User | null = null;

  if (params.googleSub) {
    existingUser = await prisma.user.findUnique({
      where: { googleSub: params.googleSub },
    });
  }
  if (!existingUser && cleanEmail) {
    existingUser = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });
  }
  if (!existingUser && cleanPhone) {
    existingUser = await prisma.user.findUnique({
      where: { phone: cleanPhone },
    });
  }

  // If user wasn't found by exact phone string, check normalized phone match
  if (!existingUser && cleanPhone) {
    const usersWithPhone = await prisma.user.findMany({
      where: { phone: { not: null } },
    });
    existingUser =
      usersWithPhone.find((u) => phonesMatch(u.phone, cleanPhone)) || null;
  }

  if (params.googleSub && existingUser?.googleSub && existingUser.googleSub !== params.googleSub) throw new Error("This account is already linked to a different Google account.");

  const displayName =
    params.name?.trim() ||
    existingUser?.name ||
    (cleanEmail ? cleanEmail.split("@")[0] : `Guest ${cleanPhone?.slice(-4)}`);

  let user: User;
  if (!existingUser) {
    user = await prisma.user.create({
      data: {
        name: displayName,
        email: cleanEmail,
        phone: cleanPhone,
        googleSub: params.googleSub || null,
        avatarUrl: params.avatarUrl || null,
        accountStatus: "verified",
        onboardingCompleted: Boolean(params.name?.trim()),
      },
    });
  } else {
    // Check if updating email/phone would conflict with another record
    const canSetEmail =
      cleanEmail &&
      cleanEmail !== existingUser.email &&
      !(await prisma.user.findUnique({ where: { email: cleanEmail } }));
    const canSetPhone =
      cleanPhone &&
      cleanPhone !== existingUser.phone &&
      !(await prisma.user.findUnique({ where: { phone: cleanPhone } }));

    user = await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        name: params.name?.trim() ? params.name.trim() : existingUser.name,
        ...(canSetEmail ? { email: cleanEmail } : {}),
        ...(canSetPhone ? { phone: cleanPhone } : {}),
        ...(params.googleSub ? { googleSub: params.googleSub } : {}),
        ...(params.avatarUrl && !existingUser.avatarImage ? { avatarUrl: params.avatarUrl } : {}),
        accountStatus: "verified",
      },
    });
  }

  const { newlyLinkedWeddings, claimStatus } =
    await linkUserToMatchingGuestRecords(user, params.claimInviteToken);

  return {
    user: mapUserToDTO(user),
    newlyLinkedWeddings,
    claimStatus,
  };
}

export interface WeddingAccessResult {
  wedding: WeddingDTO | null;
  role: "host" | "guest" | "none";
  detailedRole: EventAccessRole;
  isOwner: boolean;
  canManage: boolean;
  canManageRoles: boolean;
  canAccessFinances: boolean;
  canAccessFamily: boolean;
  canAccessSocial: boolean;
  canViewUpdates: boolean;
  guestRecord?: GuestDTO;
  invitationGroupId?: string | null;
}

function emptyAccess(wedding: WeddingDTO | null): WeddingAccessResult {
  return {
    wedding,
    role: "none",
    detailedRole: "none",
    isOwner: false,
    canManage: false,
    canManageRoles: false,
    canAccessFinances: false,
    canAccessFamily: false,
    canAccessSocial: false,
    canViewUpdates: false,
  };
}

/**
 * FR-08: Server-side role-based access control check for a wedding.
 */
export async function getWeddingAccess(
  weddingIdOrSlug: string,
  userId?: string | null
): Promise<WeddingAccessResult> {
  const wedding = await prisma.wedding.findFirst({
    where: {
      OR: [{ id: weddingIdOrSlug }, { slug: weddingIdOrSlug }],
    },
  });

  if (!wedding) {
    return emptyAccess(null);
  }

  const weddingDTO = mapWeddingToDTO(wedding);

  if (!userId) {
    return emptyAccess(weddingDTO);
  }

  if (wedding.ownerUserId === userId) {
    return {
      wedding: weddingDTO,
      role: "host",
      detailedRole: "owner",
      isOwner: true,
      canManage: true,
      canManageRoles: true,
      canAccessFinances: true,
      canAccessFamily: true,
      canAccessSocial: true,
      canViewUpdates: true,
    };
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    return emptyAccess(weddingDTO);
  }

  let membership = await prisma.eventMembership.findUnique({
    where: {
      weddingId_userId: {
        weddingId: wedding.id,
        userId: user.id,
      },
    },
  });

  // Auto-claim pending role invites for this event if contact matches
  const pendingInvites = await prisma.eventRoleInvite.findMany({
    where: { weddingId: wedding.id, status: "pending", requiresAcceptance: false },
  });
  const matchingInvite = pendingInvites.find(
    (inv) =>
      (user.email && emailsMatch(inv.email, user.email)) ||
      (user.phone && phonesMatch(inv.phone, user.phone))
  );
  if (matchingInvite) {
    const rank: Record<string, number> = {
      guest: 1,
      close_family: 2,
      co_admin: 3,
      host: 4,
      owner: 4,
    };
    const nextRole =
      membership &&
      membership.membershipStatus === "active" &&
      (rank[membership.role] || 0) >= (rank[matchingInvite.role] || 0)
        ? membership.role
        : matchingInvite.role;
    membership = await prisma.eventMembership.upsert({
      where: {
        weddingId_userId: { weddingId: wedding.id, userId: user.id },
      },
      create: {
        weddingId: wedding.id,
        userId: user.id,
        role: nextRole,
        membershipStatus: "active",
      },
      update: {
        role: nextRole,
        membershipStatus: "active",
      },
    });
    await prisma.eventRoleInvite.update({
      where: { id: matchingInvite.id },
      data: { status: "accepted" },
    });
  }

  const weddingGuests = await prisma.guest.findMany({
    where: { weddingId: wedding.id },
  });

  // A guest record belongs to exactly one verified account once claimed.
  // Match the caller's own guest first, then only unclaimed guests by contact.
  const ownGuest = accountGuest(weddingGuests, user.id, membership?.linkedGuestId);
  const unclaimedContactGuest = ownGuest
    ? undefined
    : weddingGuests.find(
        (g) =>
          !g.linkedUserId &&
          ((user.email && emailsMatch(g.email, user.email)) ||
            (user.phone && phonesMatch(g.phone, user.phone)))
      );
  let matchingGuest = ownGuest || unclaimedContactGuest;

  if (matchingGuest && matchingGuest.linkedUserId !== user.id) {
    const claim = await prisma.guest.updateMany({
      where: { id: matchingGuest.id, linkedUserId: null },
      data: { linkedUserId: user.id },
    });
    if (claim.count === 0) matchingGuest = undefined;
  }

  if (
    (membership && membership.membershipStatus === "active") ||
    matchingGuest
  ) {
    if (matchingGuest && matchingGuest.linkedUserId !== user.id) {
      membership = await prisma.eventMembership.upsert({
        where: {
          weddingId_userId: {
            weddingId: wedding.id,
            userId: user.id,
          },
        },
        create: {
          weddingId: wedding.id,
          userId: user.id,
          role: "guest",
          membershipStatus: "active",
          linkedGuestId: matchingGuest.id,
        },
        update: {
          membershipStatus: "active",
          linkedGuestId: matchingGuest.id,
        },
      });
    }

    const rawRole = membership?.membershipStatus === "active" ? membership.role : "guest";
    const isCoAdmin = rawRole === "co_admin" || rawRole === "host";
    const isCloseFamily = rawRole === "close_family";
    const celebrationAccess = canViewCelebration(isCoAdmin, matchingGuest?.rsvpStatus, membership?.membershipStatus === "revoked" ? "revoked" : matchingGuest?.accessStatus);
    const detailedRole: EventAccessRole = isCoAdmin
      ? "co_admin"
      : isCloseFamily
      ? "close_family"
      : "guest";

    return {
      wedding: weddingDTO,
      role: isCoAdmin ? "host" : "guest",
      detailedRole,
      isOwner: false,
      canManage: isCoAdmin,
      canManageRoles: false,
      canAccessFinances: isCoAdmin,
      canAccessFamily: isCoAdmin || (isCloseFamily && celebrationAccess),
      canAccessSocial: celebrationAccess,
      canViewUpdates: celebrationAccess,
      invitationGroupId: matchingGuest?.invitationGroupId ?? null,
      guestRecord: matchingGuest
        ? mapGuestToDTO({
            ...matchingGuest,
            linkedUserId: matchingGuest.linkedUserId || user.id,
          })
        : undefined,
    };
  }

  return emptyAccess(weddingDTO);
}

async function assertCanManageWedding(
  weddingId: string,
  userId: string,
  forbiddenMessage: string
): Promise<Wedding> {
  const wedding = await prisma.wedding.findUnique({ where: { id: weddingId } });
  if (!wedding) throw new Error("Wedding event not found.");
  if (wedding.ownerUserId === userId) return wedding;
  const membership = await prisma.eventMembership.findUnique({
    where: { weddingId_userId: { weddingId, userId } },
  });
  if (
    membership &&
    membership.membershipStatus === "active" &&
    (membership.role === "co_admin" || membership.role === "host")
  ) {
    return wedding;
  }
  throw new Error(forbiddenMessage);
}

async function generateUniqueWeddingSlug(
  coupleNames: string,
  eventTitle: string
): Promise<string> {
  const base = `${coupleNames}-${eventTitle}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);

  const cleanBase = base || "wedding-celebration";
  const existing = await prisma.wedding.findUnique({
    where: { slug: cleanBase },
  });
  if (!existing) {
    return cleanBase;
  }
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${cleanBase}-${suffix}`;
}

/**
 * FR-02: Create a wedding with field and date range validation.
 */
export async function createWedding(params: {
  eventType?: string;
  otherEventType?: string;
  moodTheme?: string;
  ownerUserId: string;
  coupleNames?: string;
  eventTitle: string;
  date: string;
  endDate: string;
  venue: string;
  description?: string;
  hostApprovalAlerts?: unknown;
}): Promise<WeddingDTO> {
  const eventType = params.eventType || "Wedding";
  if (!EVENT_TYPES.includes(eventType)) throw new Error("Choose a valid event type.");
  const otherEventType = params.otherEventType?.trim() || "";
  if (eventType === "Other" && !otherEventType) throw new Error("Name your event type.");
  const moodTheme = normalizeEventMood(params.moodTheme);
  const coupleNames = eventType === "Wedding" ? (params.coupleNames?.trim() || "") : params.eventTitle.trim();
  const eventTitle = params.eventTitle.trim();
  const venue = params.venue.trim();
  const description = params.description?.trim() || null;

  if (!eventTitle || eventTitle.length < 3) {
    throw new Error("Event title is required (at least 3 characters).");
  }
  if (!venue || venue.length < 3) {
    throw new Error("Venue is required.");
  }

  const parsedDate = new Date(params.date);
  if (isNaN(parsedDate.getTime())) {
    throw new Error("Please provide a valid start date (From).");
  }
  if (parsedDate.getFullYear() < 2024 || parsedDate.getFullYear() > 2036) {
    throw new Error("Please enter a valid start date between 2024 and 2036.");
  }

  const parsedEndDate = new Date(params.endDate);
  if (isNaN(parsedEndDate.getTime())) {
    throw new Error("Please provide a valid end date (To).");
  }
  if (parsedEndDate.getFullYear() < 2024 || parsedEndDate.getFullYear() > 2036) {
    throw new Error("Please enter a valid end date between 2024 and 2036.");
  }
  if (parsedEndDate.getTime() < parsedDate.getTime()) {
    throw new Error(
      "The end date (To) must be on or after the start date (From)."
    );
  }

  const approvalSettings = params.hostApprovalAlerts === undefined ? {} : hostApprovalSettingsUpdate(params.hostApprovalAlerts);
  const slug = await generateUniqueWeddingSlug(coupleNames, eventTitle);

  const created = await prisma.$transaction(async (tx) => {
    const w = await tx.wedding.create({
      data: {
        slug,
        eventType,
        otherEventType,
        moodTheme,
        ownerUserId: params.ownerUserId,
        coupleNames,
        eventTitle,
        date: parsedDate,
        endDate: parsedEndDate,
        venue,
        description,
        ...approvalSettings,
      },
    });

    await tx.eventMembership.create({
      data: {
        weddingId: w.id,
        userId: params.ownerUserId,
        role: "host",
        membershipStatus: "active",
      },
    });

    await tx.analyticsEvent.create({
      data: {
        weddingId: w.id,
        eventType: "wedding_created",
        actorRole: "host",
        summary: `Created wedding event: ${w.eventTitle}`,
        metadataJson: JSON.stringify({ slug: w.slug }),
      },
    });

    return w;
  });

  return mapWeddingToDTO(created);
}

function applyCoupleNameUpdates(
  setup: ReturnType<typeof parseEventSetup>,
  updates: { groomName?: string; brideName?: string }
) {
  for (const key of ["groomName", "brideName"] as const) {
    if (updates[key] !== undefined) {
      if (typeof updates[key] !== "string") throw new Error("Invalid event details.");
      setup[key] = updates[key].trim().slice(0, 500);
    }
  }
}

/**
 * FR-02: Edit wedding details (Owner or Co-Admin).
 */
export async function updateWedding(
  weddingId: string,
  actorUserId: string,
  updates: {
    eventType?: string;
    setup?: unknown;
    moodTheme?: string;
    groomName?: string;
    brideName?: string;
    coupleNames?: string;
    eventTitle?: string;
    date?: string;
    endDate?: string;
    venue?: string;
    description?: string;
    invitations?: unknown;
    hostApprovalAlerts?: unknown;
  }
): Promise<WeddingDTO> {
  const wedding = await assertCanManageWedding(
    weddingId,
    actorUserId,
    "Forbidden: Only event organizers can edit event details."
  );

  const dataToUpdate: {
    eventType?: string;
    setupDetails?: string;
    moodTheme?: string;
    coupleNames?: string;
    eventTitle?: string;
    date?: Date;
    endDate?: Date | null;
    venue?: string;
    description?: string | null;
    hostApprovalWhatsApp?: string | null;
    hostApprovalOptedInAt?: Date | null;
  } = {};

  if (updates.hostApprovalAlerts !== undefined) {
    if (wedding.ownerUserId !== actorUserId) throw new Error("Only the event owner can change host approval alerts.");
    Object.assign(dataToUpdate, hostApprovalSettingsUpdate(updates.hostApprovalAlerts, wedding));
  }

  if (updates.eventType !== undefined) {
    if (typeof updates.eventType !== "string" || !EVENT_TYPES.includes(updates.eventType)) throw new Error("Choose a valid event type.");
    if (updates.eventType === "Other" && !wedding.otherEventType.trim()) throw new Error("Name your event type first.");
    dataToUpdate.eventType = updates.eventType;
  }
  const finalEventType = dataToUpdate.eventType || wedding.eventType;

  if (updates.moodTheme !== undefined) {
    dataToUpdate.moodTheme = normalizeEventMood(updates.moodTheme);
  }

  if (updates.coupleNames !== undefined) {
    const val = updates.coupleNames.trim();
    if (val.length < 3) {
      throw new Error("Couple names must be at least 3 characters.");
    }
    dataToUpdate.coupleNames = val;
  }
  if (updates.eventTitle !== undefined) {
    const val = updates.eventTitle.trim();
    if (val.length < 3) {
      throw new Error("Event title must be at least 3 characters.");
    }
    dataToUpdate.eventTitle = val;
  }
  if (updates.venue !== undefined) {
    const val = updates.venue.trim();
    if (val.length < 3) {
      throw new Error("Venue is required.");
    }
    dataToUpdate.venue = val;
  }
  if (updates.date !== undefined) {
    const parsed = new Date(updates.date);
    if (isNaN(parsed.getTime())) {
      throw new Error("Please provide a valid start date (From).");
    }
    dataToUpdate.date = parsed;
  }
  if (updates.endDate !== undefined) {
    const parsedEnd = new Date(updates.endDate);
    if (isNaN(parsedEnd.getTime())) {
      throw new Error("Please provide a valid end date (To).");
    }
    dataToUpdate.endDate = parsedEnd;
  }

  const finalStartDate = dataToUpdate.date || wedding.date;
  const finalEndDate =
    dataToUpdate.endDate !== undefined ? dataToUpdate.endDate : wedding.endDate;
  if (finalEndDate && finalEndDate.getTime() < finalStartDate.getTime()) {
    throw new Error(
      "The end date (To) must be on or after the start date (From)."
    );
  }

  if (updates.description !== undefined) {
    dataToUpdate.description = updates.description.trim() || null;
  }

  let workingSetup: EventSetup | null = null;
  if (updates.setup !== undefined) {
    const setup = normalizeEventSetup(updates.setup);
    applyCoupleNameUpdates(setup, updates);
    for (const asset of [setup.card, ...setup.photos, ...setup.subEvents.map(sub => sub.card), setup.music?.asset ?? null].filter(Boolean)) {
      const stored = asset && await prisma.eventAsset.findFirst({ where: { id: asset.id, weddingId } });
      if (!stored || !asset) throw new Error("Upload media to this event before saving.");
      asset.name = stored.name; asset.mime = stored.mime;
    }
    if (setup.music?.asset && setup.music.asset.mime !== "audio/mpeg") throw new Error("Background music must be an uploaded MP3 file.");
    if (setup.photos.some(photo => !photo.mime.startsWith("image/"))) throw new Error("Couple photos must be images.");
    validateSubEventDates(setup, finalStartDate, finalEndDate);
    workingSetup = setup;
    dataToUpdate.setupDetails = JSON.stringify(setup);
    if (finalEventType === "Wedding") dataToUpdate.coupleNames = [setup.groomName, setup.brideName].filter(Boolean).join(" & ");
  }
  if (updates.setup === undefined) {
    const setup = parseEventSetup(wedding.setupDetails);
    if (updates.groomName !== undefined || updates.brideName !== undefined || updates.eventType !== undefined) {
      applyCoupleNameUpdates(setup, updates);
      if (finalEventType === "Wedding") dataToUpdate.coupleNames = [setup.groomName, setup.brideName].filter(Boolean).join(" & ");
      dataToUpdate.setupDetails = JSON.stringify(setup);
    }
    validateSubEventDates(setup, finalStartDate, finalEndDate);
    workingSetup = setup;
  }

  const updated = updates.invitations !== undefined
    ? await prisma.$transaction(async (tx) => {
        // Read and validate the library after taking the lock, not against a
        // stale pre-transaction snapshot from a concurrent organizer save.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${weddingId}:invitation-library`}, 0))::text`;
        const current = await tx.wedding.findUniqueOrThrow({ where: { id: weddingId }, select: { setupDetails: true } });
        const baseSetup = workingSetup || parseEventSetup(wedding.setupDetails);
        const existing = await tx.invitationCard.findMany({
          where: { weddingId },
          select: { id: true, linkKey: true, name: true, assetId: true, target: true, isDefault: true },
        });
        const payload = updates.invitations as Record<string, unknown> | null;
        const rawItems = payload && typeof payload === "object" && !Array.isArray(payload) && Array.isArray(payload.items) ? payload.items : [];
        const assetIds = new Set<string>();
        for (const raw of rawItems) {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
          const value = raw as Record<string, unknown>;
          if (typeof value.assetId === "string") assetIds.add(value.assetId);
          else if (value.asset && typeof value.asset === "object" && typeof (value.asset as Record<string, unknown>).id === "string") {
            assetIds.add(String((value.asset as Record<string, unknown>).id));
          }
        }
        for (const asset of baseSetup.photos) assetIds.add(asset.id);
        if (baseSetup.card) assetIds.add(baseSetup.card.id);
        for (const sub of baseSetup.subEvents) if (sub.card) assetIds.add(sub.card.id);
        const assets = assetIds.size
          ? await tx.eventAsset.findMany({ where: { weddingId, id: { in: Array.from(assetIds) } }, select: { id: true, name: true, mime: true } })
          : [];
        const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
        const plan = planInvitationLibrary({
          setup: baseSetup,
          previousSetup: parseEventSetup(current.setupDetails),
          existing,
          assetMap,
          input: updates.invitations,
        });
        workingSetup = plan.setup;
        dataToUpdate.setupDetails = JSON.stringify(plan.setup);
        if (finalEventType === "Wedding") {
          dataToUpdate.coupleNames = [plan.setup.groomName, plan.setup.brideName].filter(Boolean).join(" & ");
        }
        if (plan.deleteIds.length) {
          const inUse = await tx.invitationCard.findFirst({
            where: {
              weddingId, id: { in: plan.deleteIds },
              OR: [{ groupGuests: { some: {} } }, { groupPosts: { some: {} } }, { groupUpdates: { some: {} } }],
            },
            select: { name: true },
          });
          if (inUse) throw new Error(`“${inUse.name}” is used by an invitation group. Keep the card or replace its file.`);
          await tx.invitationCard.deleteMany({ where: { weddingId, id: { in: plan.deleteIds } } });
        }
        for (const item of plan.upserts) {
          if (item.create) {
            await tx.invitationCard.create({
              data: {
                id: item.id,
                weddingId,
                linkKey: item.linkKey,
                name: item.name,
                assetId: item.assetId,
                target: item.target,
                isDefault: item.isDefault,
              },
            });
          } else {
            await tx.invitationCard.update({
              where: { id: item.id },
              data: {
                name: item.name,
                assetId: item.assetId,
                target: item.target,
                isDefault: item.isDefault,
              },
            });
          }
        }
        return tx.wedding.update({ where: { id: weddingId }, data: dataToUpdate });
      }, { timeout: 15000 })
    : await prisma.wedding.update({
        where: { id: weddingId },
        data: dataToUpdate,
      });

  return mapWeddingToDTO(updated);
}

/**
 * FR-03: Add or import guests with duplicate detection.
 * Never automatically sends invitations (invitationStatus starts as 'not_shared').
 */
export async function addGuestsToWedding(params: {
  invitationKey?: string;
  weddingId: string;
  ownerUserId: string;
  source: GuestSource;
  candidates: Array<{
    name: string;
    email?: string | null;
    phone?: string | null;
    guestGroup?: string;
    partySize?: number;
  }>;
  skipDuplicates?: boolean;
}): Promise<{
  added: GuestDTO[];
  duplicatesFlagged: Array<{
    candidate: { name: string; email?: string | null; phone?: string | null };
    existingGuest: GuestDTO;
    reason: string;
  }>;
}> {
  const wedding = await assertCanManageWedding(
    params.weddingId,
    params.ownerUserId,
    "Forbidden: Only event organizers can manage the guest list."
  );

  if (!Array.isArray(params.candidates) || params.candidates.length > 500) throw new Error("Choose up to 500 contacts at a time.");
  // Validate the complete batch before writing any guest, avoiding partial imports.
  const candidates = params.candidates.map((raw, index) => {
    const value = contactValues({name:raw.name,phone:raw.phone || "",email:raw.email || ""});
    if (value.error) throw new Error(`Contact ${index + 1}: ${value.error}`);
    return {...raw,name:value.name,phone:value.phone,email:value.email || null};
  });

  if (
    params.invitationKey &&
    !(await resolveInvitationChoiceForEvent(
      { id: wedding.id, eventTitle: wedding.eventTitle, setup: parseEventSetup(wedding.setupDetails) },
      params.invitationKey
    ))
  ) {
    throw new Error("Select an available invitation card for these guests.");
  }
  const existingGuests = await prisma.guest.findMany({
    where: { weddingId: wedding.id },
    include: { addedBy: { select: { name: true } } },
  });

  const allUsers = await prisma.user.findMany();
  const added: GuestDTO[] = [];
  const workingGuests: Guest[] = [...existingGuests];
  const duplicatesFlagged: Array<{
    candidate: { name: string; email?: string | null; phone?: string | null };
    existingGuest: GuestDTO;
    reason: string;
  }> = [];

  for (const raw of candidates) {
    const {name,email,phone} = raw;

    const dupByEmail = email
      ? workingGuests.find((g) => emailsMatch(g.email, email))
      : undefined;
    const dupByPhone = phone
      ? workingGuests.find((g) => phonesMatch(g.phone, phone))
      : undefined;

    const duplicate = dupByEmail || dupByPhone;
    if (duplicate) {
      const reason = dupByEmail
        ? "This email is already in the guest list."
        : "This mobile number is already in the guest list.";
      duplicatesFlagged.push({
        candidate: { name, email, phone },
        existingGuest: mapGuestToDTO(duplicate),
        reason,
      });
      if (params.skipDuplicates !== false) {
        continue;
      }
    }

    const matchingUser = allUsers.find(
      (u) =>
        (email && emailsMatch(u.email, email)) ||
        (phone && phonesMatch(u.phone, phone))
    );

    const partySize =
      typeof raw.partySize === "number" && Number.isFinite(raw.partySize)
        ? Math.min(20, Math.max(1, Math.round(raw.partySize)))
        : 1;
    const guestGroup = normalizeGuestGroup(raw.guestGroup);

    const createdGuest = await prisma.guest.create({
      data: {
        weddingId: wedding.id,
        invitationKey: params.invitationKey || "",
        name,
        email,
        phone,
        guestGroup,
        partySize,
        inviteToken: `inv_${crypto.randomBytes(8).toString("hex")}`,
        invitationStatus: "not_shared",
        rsvpStatus: "pending",
        linkedUserId: matchingUser?.id || null,
        source: params.source,
        addedByUserId: params.ownerUserId,
      },
      include: { addedBy: { select: { name: true } } },
    });

    workingGuests.push(createdGuest);
    added.push(mapGuestToDTO(createdGuest));

    if (matchingUser) {
      await prisma.eventMembership.upsert({
        where: {
          weddingId_userId: {
            weddingId: wedding.id,
            userId: matchingUser.id,
          },
        },
        create: {
          weddingId: wedding.id,
          userId: matchingUser.id,
          role: "guest",
          membershipStatus: "active",
          linkedGuestId: createdGuest.id,
        },
        update: {
          membershipStatus: "active",
          linkedGuestId: createdGuest.id,
        },
      });
    }
  }

  if (params.source === "contact_picker" || params.source === "file_import") {
    await trackAnalyticsEvent({
      weddingId: wedding.id,
      eventType: "contact_import_completed",
      actorRole: "host",
      summary: `Imported ${added.length} contact(s) via ${params.source}`,
      metadata: {
        source: params.source,
        importedCount: added.length,
        duplicatesFlagged: duplicatesFlagged.length,
      },
    });
  }

  if (added.length > 0) {
    await trackAnalyticsEvent({
      weddingId: wedding.id,
      eventType: "guest_added",
      actorRole: "host",
      summary: `Added ${added.length} guest(s) to the invitation list`,
      metadata: {
        count: added.length,
        source: params.source,
      },
    });
  }

  return { added, duplicatesFlagged };
}

/**
 * FR-05: Submit or update an RSVP from a guest (before or after registration).
 * Links to the correct guest record and safely flags conflicting records so no RSVP data is lost.
 */
function parseOptionalDate(value?: string | null): Date | null {
  if (!value || !value.trim()) return null;
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) {
    throw new Error("Please select a valid planned attendance date.");
  }
  return parsed;
}

export async function submitGuestRsvp(params: {
  weddingSlugOrId: string;
  invitationKey?: string;
  inviteToken?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  rsvpStatus: RsvpStatus;
  rsvpNote?: string | null;
  partySize?: number;
  plannedArrival?: string | null;
  plannedDeparture?: string | null;
  sharePlannedDates?: boolean;
  authenticatedUserId?: string | null;
  verifiedContactOnly?: boolean;
  whatsappOptIn?: boolean;
}, client: Prisma.TransactionClient = prisma): Promise<{
  guest: GuestDTO;
  resolutionType: "updated_existing" | "created_new" | "flagged_conflict";
}> {
  if (!["yes", "no", "maybe"].includes(params.rsvpStatus)) {
    throw new Error("RSVP response must be Yes, No, or Maybe.");
  }

  const parsedArrival =
    params.rsvpStatus === "no" ? null : parseOptionalDate(params.plannedArrival);
  const parsedDeparture =
    params.rsvpStatus === "no" ? null : parseOptionalDate(params.plannedDeparture);
  if (
    parsedArrival &&
    parsedDeparture &&
    parsedDeparture.getTime() < parsedArrival.getTime()
  ) {
    throw new Error("Planned departure date must be on or after arrival date.");
  }
  const safePartySize =
    typeof params.partySize === "number" && Number.isFinite(params.partySize)
      ? Math.min(20, Math.max(1, Math.round(params.partySize)))
      : undefined;
  const plannedFields = {
    ...(safePartySize !== undefined ? { partySize: safePartySize } : {}),
    ...(params.plannedArrival !== undefined || params.rsvpStatus === "no"
      ? { plannedArrival: parsedArrival }
      : {}),
    ...(params.plannedDeparture !== undefined || params.rsvpStatus === "no"
      ? { plannedDeparture: parsedDeparture }
      : {}),
    ...(params.sharePlannedDates !== undefined
      ? { sharePlannedDates: Boolean(params.sharePlannedDates) }
      : {}),
  };

  const cleanName = params.name.trim();
  const cleanEmail = normalizeEmail(params.email);
  const cleanPhone = normalizePhone(params.phone);

  if (!cleanName) {
    throw new Error("Please enter your full name to submit your RSVP.");
  }
  if (!cleanEmail && !cleanPhone && !params.inviteToken) {
    throw new Error(
      "Please provide your email address or phone number so we can record your RSVP."
    );
  }

  const wedding = await client.wedding.findFirst({
    where: {
      OR: [{ slug: params.weddingSlugOrId }, { id: params.weddingSlugOrId }],
    },
  });
  if (!wedding) {
    throw new Error("Wedding invitation not found.");
  }
  if (missingEventDetails(mapWeddingToDTO(wedding)).length) throw new Error("The host is still completing this event invitation.");


  const resolvedInvitation = params.invitationKey
    ? await resolveInvitationChoiceForEvent(
        { id: wedding.id, eventTitle: wedding.eventTitle, setup: mapWeddingToDTO(wedding).setup },
        params.invitationKey
      )
    : await resolveInvitationChoiceForEvent(
        { id: wedding.id, eventTitle: wedding.eventTitle, setup: mapWeddingToDTO(wedding).setup },
        "overall"
      );
  if (params.invitationKey && !resolvedInvitation) {
    throw new Error("Choose an available invitation.");
  }

  const directKey = resolvedInvitation?.key;
  const rsvpCard = directKey && directKey !== "overall" &&
    !mapWeddingToDTO(wedding).setup.subEvents.some((event) => event.id === directKey)
    ? await client.invitationCard.findFirst({
        where: { weddingId: wedding.id, OR: [{ id: directKey }, { linkKey: directKey }] },
        select: { id: true },
      })
    : null;

  const weddingGuests = await client.guest.findMany({
    where: { weddingId: wedding.id },
  });

  let targetGuest = params.inviteToken
    ? weddingGuests.find((g) => g.inviteToken === params.inviteToken)
    : undefined;

  if (!targetGuest && params.authenticatedUserId) {
    const member = await client.eventMembership.findUnique({ where: { weddingId_userId: { weddingId: wedding.id, userId: params.authenticatedUserId } } });
    targetGuest = accountGuest(weddingGuests, params.authenticatedUserId, member?.linkedGuestId);
  }

  // Personal invitation links are single-owner. Once claimed, only the same
  // verified account may submit or update an RSVP through that link.
  if (
    targetGuest?.linkedUserId &&
    targetGuest.linkedUserId !== params.authenticatedUserId
  ) {
    throw new InviteClaimConflictError();
  }

  const isClaimedByOther = (guest: Guest) =>
    Boolean(
      guest.linkedUserId && guest.linkedUserId !== params.authenticatedUserId
    );
  const claimableContactMatch = (matches: (guest: Guest) => boolean) =>
    weddingGuests.find((g) => !isClaimedByOther(g) && matches(g));
  const emailMatch = cleanEmail
    ? claimableContactMatch((g) => emailsMatch(g.email, cleanEmail))
    : undefined;
  const phoneMatch = cleanPhone && !params.verifiedContactOnly
    ? claimableContactMatch((g) => phonesMatch(g.phone, cleanPhone))
    : undefined;
  if (
    !targetGuest &&
    !emailMatch &&
    !phoneMatch &&
    weddingGuests.some(
      (g) =>
        isClaimedByOther(g) &&
        ((cleanEmail && emailsMatch(g.email, cleanEmail)) ||
          (!params.verifiedContactOnly && cleanPhone && phonesMatch(g.phone, cleanPhone)))
    )
  ) {
    throw new InviteClaimConflictError(
      "This email or phone number belongs to a guest invitation claimed by a verified Google account. Sign in with that account to update the RSVP, or ask the host for your own invitation link."
    );
  }

  let resolutionType: "updated_existing" | "created_new" | "flagged_conflict" =
    "updated_existing";
  // Verified email matches take the same atomic first-claim path as personal
  // links; an unverified communication number is never an identity match.
  if (!targetGuest && params.verifiedContactOnly && emailMatch) targetGuest = emailMatch;
  const now = new Date();

  let updatedGuest: Guest;

  // Case A: Email matched one guest, Phone matched a DIFFERENT guest -> Conflict!
  if (
    !targetGuest &&
    emailMatch &&
    phoneMatch &&
    emailMatch.id !== phoneMatch.id
  ) {
    resolutionType = "flagged_conflict";
    updatedGuest = await client.guest.update({
      where: { id: emailMatch.id },
      data: {
        hasConflict: true,
        conflictReason: `Email (${cleanEmail}) matched "${emailMatch.name}", while phone (${cleanPhone}) matched another guest record "${phoneMatch.name}".`,
        conflictIncomingName: cleanName,
        conflictIncomingEmail: cleanEmail,
        conflictIncomingPhone: cleanPhone,
        conflictIncomingRsvp: params.rsvpStatus,
        conflictIncomingNote: params.rsvpNote?.trim() || null,
        conflictDuplicateGuestId: phoneMatch.id,
      },
    });
  } else if (!targetGuest && (emailMatch || phoneMatch)) {
    const matched = (emailMatch || phoneMatch)!;
    const existingFirst = matched.name.trim().split(/\s+/)[0].toLowerCase();
    const incomingFirst = cleanName.split(/\s+/)[0].toLowerCase();
    const isUnverifiedDifferentPerson =
      !params.inviteToken &&
      !params.authenticatedUserId &&
      matched.rsvpStatus !== "pending" &&
      existingFirst !== incomingFirst &&
      !cleanName.toLowerCase().includes(existingFirst);

    if (isUnverifiedDifferentPerson) {
      resolutionType = "flagged_conflict";
      updatedGuest = await client.guest.update({
        where: { id: matched.id },
        data: {
          hasConflict: true,
          conflictReason: `A new RSVP (${params.rsvpStatus.toUpperCase()}) was submitted with matching contact info under name "${cleanName}" while "${matched.name}" had already responded ${matched.rsvpStatus.toUpperCase()}.`,
          conflictIncomingName: cleanName,
          conflictIncomingEmail: cleanEmail,
          conflictIncomingPhone: cleanPhone,
          conflictIncomingRsvp: params.rsvpStatus,
          conflictIncomingNote: params.rsvpNote?.trim() || null,
        },
      });
    } else {
      updatedGuest = await client.guest.update({
        where: { id: matched.id },
        data: {
          name: cleanName,
          email: cleanEmail || matched.email,
          phone: cleanPhone || matched.phone,
          rsvpStatus: params.rsvpStatus,
          rsvpNote: params.rsvpNote?.trim() || null,
          rsvpUpdatedAt: now,
          invitationStatus: "responded",
          ...plannedFields,
          ...(params.authenticatedUserId &&
          (!matched.linkedUserId ||
            matched.linkedUserId === params.authenticatedUserId)
            ? { linkedUserId: params.authenticatedUserId }
            : {}),
        },
      });
    }
  } else if (targetGuest) {
    if (params.authenticatedUserId) {
      const claimed = await client.guest.updateMany({
        where: {
          id: targetGuest.id,
          OR: [
            { linkedUserId: null },
            { linkedUserId: params.authenticatedUserId },
          ],
        },
        data: { linkedUserId: params.authenticatedUserId },
      });
      if (claimed.count === 0) throw new InviteClaimConflictError();
    }
    updatedGuest = await client.guest.update({
      where: { id: targetGuest.id },
      data: {
        name: cleanName,
        email: cleanEmail || targetGuest.email,
        phone: cleanPhone || targetGuest.phone,
        rsvpStatus: params.rsvpStatus,
        rsvpNote: params.rsvpNote === undefined ? targetGuest.rsvpNote : params.rsvpNote?.trim() || null,
        rsvpUpdatedAt: now,
        invitationStatus: "responded",
        ...plannedFields,
      },
    });
  } else {
    resolutionType = "created_new";
    updatedGuest = await client.guest.create({
      data: {
        weddingId: wedding.id,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        partySize: safePartySize ?? 1,
        plannedArrival: parsedArrival,
        plannedDeparture: parsedDeparture,
        sharePlannedDates: params.sharePlannedDates ?? true,
        inviteToken: `inv_${crypto.randomBytes(8).toString("hex")}`,
        invitationStatus: "responded",
        rsvpStatus: params.rsvpStatus,
        rsvpNote: params.rsvpNote?.trim() || null,
        rsvpUpdatedAt: now,
        linkedUserId: params.authenticatedUserId || null,
        source: "self_rsvp",
        invitationKey: resolvedInvitation?.key || params.invitationKey || "overall",
      },
    });
  }

  // Attendance does not approve access. A withdrawn Yes stops the pending
  // request; a previous explicit decline/revocation remains in force.
  updatedGuest = await client.guest.update({ where: { id: updatedGuest.id }, data: {
    ...(resolutionType !== "flagged_conflict" ? { rsvpInvitationCardId: rsvpCard?.id ?? null } : {}),
    accessRequestedAt: params.rsvpStatus === "yes" && updatedGuest.accessStatus === "pending" ? updatedGuest.accessRequestedAt || now : null,
    ...(params.whatsappOptIn === false ? { whatsappConsentAt: null, whatsappConsentPhone: null } : {}),
    ...(params.whatsappOptIn === true && (!updatedGuest.whatsappConsentAt || updatedGuest.whatsappConsentPhone !== cleanPhone)
      ? { whatsappConsentAt: now, whatsappConsentPhone: cleanPhone } : {}),
  } });

  if (
    params.authenticatedUserId &&
    (!updatedGuest.linkedUserId ||
      updatedGuest.linkedUserId === params.authenticatedUserId)
  ) {
    await client.eventMembership.upsert({
      where: {
        weddingId_userId: {
          weddingId: wedding.id,
          userId: params.authenticatedUserId,
        },
      },
      create: {
        weddingId: wedding.id,
        userId: params.authenticatedUserId,
        role: "guest",
        membershipStatus: "active",
        linkedGuestId: updatedGuest.id,
      },
      update: {
        linkedGuestId: updatedGuest.id,
      },
    });
  }

  await client.analyticsEvent.create({ data: {
    weddingId: wedding.id, eventType: "rsvp_submitted", actorRole: "guest",
    summary: `Guest submitted RSVP response: ${params.rsvpStatus.toUpperCase()}`,
    metadataJson: JSON.stringify({ rsvpStatus: params.rsvpStatus, resolutionType }),
  } });

  return {
    guest: mapGuestToDTO(updatedGuest),
    resolutionType,
  };
}

/**
 * Releases a personal invitation claim so it can be claimed again by the
 * guest's correct Google account. Revokes guest-role memberships that were
 * created through that claim; organizer roles are left untouched.
 */
export async function resetGuestInvitationClaim(params: {
  weddingId: string;
  actorUserId: string;
  guestId: string;
}): Promise<GuestDTO> {
  await assertCanManageWedding(
    params.weddingId,
    params.actorUserId,
    "Only the event owner or a co-admin can reset this invitation link."
  );

  const guest = await prisma.guest.findFirst({
    where: { id: params.guestId, weddingId: params.weddingId },
  });
  if (!guest) throw new Error("Guest not found.");

  const updated = await prisma.guest.update({
    where: { id: guest.id },
    data: { linkedUserId: null, accessStatus:"pending", accessRequestedAt:null, accessReviewedAt:null, accessReviewedByUserId:null, whatsappConsentAt:null, whatsappConsentPhone:null, approvalVersion:{increment:1} },
  });

  await prisma.eventMembership.deleteMany({
    where: {
      weddingId: params.weddingId,
      linkedGuestId: guest.id,
      role: "guest",
    },
  });

  return mapGuestToDTO(updated);
}

/**
 * FR-05: Resolve duplicate or conflicting guest record.
 */
export async function resolveGuestConflict(params: {
  weddingId: string;
  ownerUserId: string;
  guestId: string;
  resolution: "accept_incoming" | "keep_original" | "split_into_new_guest";
}): Promise<GuestDTO> {
  const wedding = await assertCanManageWedding(
    params.weddingId,
    params.ownerUserId,
    "Forbidden: Only event organizers can resolve guest conflicts."
  );

  const guest = await prisma.guest.findFirst({
    where: { id: params.guestId, weddingId: wedding.id },
  });
  if (!guest || !guest.hasConflict) {
    throw new Error("Conflicting guest record not found.");
  }

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    if (params.resolution === "accept_incoming") {
      if (guest.conflictDuplicateGuestId) {
        await tx.guest
          .delete({ where: { id: guest.conflictDuplicateGuestId } })
          .catch(() => null);
      }
      return tx.guest.update({
        where: { id: guest.id },
        data: {
          name: guest.conflictIncomingName || guest.name,
          email: guest.conflictIncomingEmail || guest.email,
          phone: guest.conflictIncomingPhone || guest.phone,
          rsvpStatus: guest.conflictIncomingRsvp || guest.rsvpStatus,
          rsvpNote: guest.conflictIncomingNote,
          rsvpUpdatedAt: now,
          invitationStatus: "responded",
          hasConflict: false,
          conflictReason: null,
          conflictIncomingName: null,
          conflictIncomingEmail: null,
          conflictIncomingPhone: null,
          conflictIncomingRsvp: null,
          conflictIncomingNote: null,
          conflictDuplicateGuestId: null,
        },
      });
    } else if (params.resolution === "split_into_new_guest") {
      await tx.guest.create({
        data: {
          weddingId: wedding.id,
          name: guest.conflictIncomingName || "Guest",
          email: guest.conflictIncomingEmail,
          phone: guest.conflictIncomingPhone,
          inviteToken: `inv_${crypto.randomBytes(8).toString("hex")}`,
          invitationStatus: "responded",
          rsvpStatus: guest.conflictIncomingRsvp || "yes",
          rsvpNote: guest.conflictIncomingNote,
          rsvpUpdatedAt: now,
          source: "self_rsvp",
        invitationKey: guest.invitationKey,
        },
      });
    }

    return tx.guest.update({
      where: { id: guest.id },
      data: {
        hasConflict: false,
        conflictReason: null,
        conflictIncomingName: null,
        conflictIncomingEmail: null,
        conflictIncomingPhone: null,
        conflictIncomingRsvp: null,
        conflictIncomingNote: null,
        conflictDuplicateGuestId: null,
      },
    });
  });

  return mapGuestToDTO(updated);
}

function resolveSubEventId(weddingRow: Wedding, subEventId?: string | null): string | null {
  if (!subEventId) return null;
  const setup = parseEventSetup(weddingRow.setupDetails);
  if (!setup.subEvents.some((s) => s.id === subEventId)) {
    throw new Error("Selected celebration was not found for this event.");
  }
  return subEventId;
}

/**
 * If the account has no WhatsApp number yet but a linked guest record (e.g.
 * added by the host) carries one, persist it on the user so the number gate
 * and broadcasts can use it. Does not set whatsappConsentAt: the guest did
 * not type the number themselves.
 */
export async function backfillUserWhatsAppPhone(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { whatsappPhone: true },
  });
  if (!user) return null;
  if (user.whatsappPhone) return user.whatsappPhone;

  const linkedGuest = await prisma.guest.findFirst({
    where: { linkedUserId: userId, phone: { not: null } },
    orderBy: { updatedAt: "desc" },
    select: { phone: true },
  });
  const phone = linkedGuest?.phone ? normalizePhone(linkedGuest.phone) : null;
  if (!phone) return null;

  await prisma.user.update({
    where: { id: userId },
    data: { whatsappPhone: phone },
  });
  return phone;
}

/**
 * Saves a communication number and optional explicit messaging consent.
 * Only records already owned by this account (or matched by verified identity)
 * receive the number; it must never be used as proof of invitation ownership.
 */
export async function saveUserWhatsAppNumber(userId: string, rawPhone: string, options: { name?: string; optIn?: boolean } = {}): Promise<UserDTO> {
  if (!validPhone(rawPhone)) {
    throw new Error("Enter a valid WhatsApp number with its country code.");
  }
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    throw new Error("Enter a valid WhatsApp number with its country code.");
  }
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) throw new Error("User not found.");

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { whatsappPhone: phone, ...(existing.whatsappPhone !== phone ? { whatsappConsentAt: null } : {}), ...(options.name?.trim() ? { name: options.name.trim().slice(0, 120) } : {}), ...(options.optIn !== undefined ? { whatsappConsentAt: options.optIn ? new Date() : null } : {}) },
  });

  // A self-declared communication number never proves ownership of a guest record.
  await linkUserToMatchingGuestRecords(updated);
  await prisma.guest.updateMany({
    where: { linkedUserId: userId },
    data: { phone, ...(existing.whatsappPhone !== phone ? { whatsappConsentAt: null, whatsappConsentPhone: null } : {}) },
  });

  await trackAnalyticsEvent({
    eventType: "whatsapp_number_saved",
    actorRole: "guest",
    summary: "Guest saved WhatsApp number for RSVP and update alerts",
    metadata: { whatsappOptIn: options.optIn === true },
  }).catch(() => undefined);

  const fresh = await prisma.user.findUnique({ where: { id: userId } });
  return mapUserToDTO(fresh ?? updated);
}

/**
 * FR-07: Host publishes, edits, or removes event updates.
 */
export async function createEventUpdate(params: {
  weddingId: string;
  authorUserId: string;
  textContent: string;
  mediaAssetId?: string | null;
  category?: UpdateCategory;
  isPinned?: boolean;
  subEventId?: string | null;
  invitationGroupId?: unknown;
}): Promise<EventUpdateDTO> {
  const wedding = await assertCanManageWedding(
    params.weddingId,
    params.authorUserId,
    "Forbidden: Only event organizers can publish event updates."
  );

  const textContent = params.textContent.trim();
  if (!textContent && !params.mediaAssetId) {
    throw new Error("Write an announcement or attach a photo or video.");
  }

  const subEventId = resolveSubEventId(wedding, params.subEventId);
  const created = await prisma.$transaction(async (tx) => {
    const invitationGroupId = await resolvePostingGroup(tx, wedding.id, params.invitationGroupId);
    if (params.isPinned) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${wedding.id}:pin`}, 0))::text`;
      await tx.socialPost.updateMany({ where: { weddingId: wedding.id, space: "social", isPinned: true }, data: { isPinned: false } });
      await tx.eventUpdate.updateMany({ where: { weddingId: wedding.id, isPinned: true }, data: { isPinned: false } });
    }
    const attachmentId = params.mediaAssetId
      ? await claimSocialAttachment(tx, wedding.id, params.mediaAssetId, params.authorUserId)
      : null;
    const update = await tx.eventUpdate.create({
      data: {
        weddingId: wedding.id,
        authorUserId: params.authorUserId,
        textContent,
        category: params.category || "announcement",
        isPinned: Boolean(params.isPinned),
        publicationStatus: "published",
        subEventId,
        invitationGroupId,
      },
      include: {
        author: { select: { name: true } },
      },
    });
    await tx.socialPost.create({
      data: {
        weddingId: wedding.id,
        authorUserId: params.authorUserId,
        space: "social",
        kind: "announcement",
        content: textContent,
        mediaAssetId: attachmentId,
        isPinned: Boolean(params.isPinned),
        status: "approved",
        subEventId,
        invitationGroupId,
        sourceUpdateId: update.id,
      },
    });
    return update;
  });

  await trackAnalyticsEvent({
    weddingId: wedding.id,
    eventType: "event_update_published",
    actorRole: "host",
    summary: `Published event update (${created.category})`,
    metadata: {
      category: created.category,
      isPinned: created.isPinned,
    },
  });

  return mapUpdateToDTO(created);
}

export async function editEventUpdate(params: {
  weddingId: string;
  updateId: string;
  authorUserId: string;
  textContent?: string;
  category?: UpdateCategory;
  isPinned?: boolean;
  subEventId?: string | null;
}): Promise<EventUpdateDTO> {
  const wedding = await assertCanManageWedding(
    params.weddingId,
    params.authorUserId,
    "Forbidden: Only event organizers can edit event updates."
  );

  const existing = await prisma.eventUpdate.findFirst({
    where: { id: params.updateId, weddingId: wedding.id },
  });
  if (!existing) {
    throw new Error("Event update not found.");
  }

  const subEventId =
    params.subEventId !== undefined
      ? resolveSubEventId(wedding, params.subEventId)
      : undefined;

  const updated = await prisma.$transaction(async (tx) => {
    if (params.isPinned) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${wedding.id}:pin`}, 0))::text`;
      await tx.socialPost.updateMany({
        where: {
          weddingId: wedding.id,
          space: "social",
          isPinned: true,
          OR: [{ sourceUpdateId: null }, { sourceUpdateId: { not: existing.id } }],
        },
        data: { isPinned: false },
      });
      await tx.eventUpdate.updateMany({ where: { weddingId: wedding.id, isPinned: true, id: { not: existing.id } }, data: { isPinned: false } });
    }
    const row = await tx.eventUpdate.update({
      where: { id: existing.id },
      data: {
        ...(params.textContent !== undefined
          ? { textContent: params.textContent.trim() }
          : {}),
        ...(params.category !== undefined ? { category: params.category } : {}),
        ...(params.isPinned !== undefined
          ? { isPinned: Boolean(params.isPinned) }
          : {}),
        ...(subEventId !== undefined ? { subEventId } : {}),
      },
      include: {
        author: { select: { name: true } },
      },
    });
    await tx.socialPost.updateMany({
      where: { sourceUpdateId: existing.id },
      data: {
        ...(params.textContent !== undefined
          ? { content: params.textContent.trim() }
          : {}),
        ...(params.isPinned !== undefined
          ? { isPinned: Boolean(params.isPinned) }
          : {}),
        ...(subEventId !== undefined ? { subEventId } : {}),
      },
    });
    return row;
  });

  return mapUpdateToDTO(updated);
}

export async function removeEventUpdate(params: {
  weddingId: string;
  updateId: string;
  authorUserId: string;
}): Promise<void> {
  const wedding = await assertCanManageWedding(
    params.weddingId,
    params.authorUserId,
    "Forbidden: Only event organizers can remove event updates."
  );

  await prisma.$transaction([
    prisma.socialPost.deleteMany({
      where: { sourceUpdateId: params.updateId, weddingId: wedding.id },
    }),
    prisma.eventUpdate.deleteMany({
      where: { id: params.updateId, weddingId: wedding.id },
    }),
  ]);
}
