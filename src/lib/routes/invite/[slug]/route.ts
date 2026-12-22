import { invitationAudience } from "@/lib/invitation-groups";
import { missingEventDetails } from "@/lib/event-setup";
import { resolveInvitationChoiceForEvent } from "@/lib/invitations";
import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedUserFromCookies,
} from "@/lib/auth";
import {
  getWeddingAccess,
  InviteClaimConflictError,
  mapGuestToDTO,
  mapWeddingToDTO,
  trackAnalyticsEvent,
} from "@/lib/db";
import { savedWhatsAppConsentNumber } from "@/lib/guest-access";
import { prisma } from "@/lib/prisma";
import { GuestRsvpError, submitSignedInRsvp } from "@/lib/guest-rsvp";

export async function GET(
  req: NextRequest,
  { params }: { params: { slug: string } }
) {
  const wedding = await prisma.wedding.findFirst({
    where: {
      OR: [{ slug: params.slug }, { id: params.slug }],
    },
  });

  if (!wedding) {
    return NextResponse.json(
      { error: "Invitation not found." },
      { status: 404 }
    );
  }

  const inviteToken = req.nextUrl.searchParams.get("guest") || undefined;
  const currentUser = await getAuthenticatedUserFromCookies();
  const access = await getWeddingAccess(wedding.id, currentUser?.id);
  if (!access.canManage && missingEventDetails(mapWeddingToDTO(wedding)).length) return NextResponse.json({error:"The host is still completing this event invitation."},{status:403});

  let matchedGuestRow = inviteToken
    ? await prisma.guest.findFirst({
        where: { weddingId: wedding.id, inviteToken },
      })
    : null;

  if (matchedGuestRow) {
    if (
      matchedGuestRow.invitationStatus === "not_shared" ||
      matchedGuestRow.invitationStatus === "link_shared"
    ) {
      matchedGuestRow = await prisma.guest.update({
        where: { id: matchedGuestRow.id },
        data: { invitationStatus: "opened" },
      });
    }
  }

  const matchedGuestDTO = matchedGuestRow
    ? mapGuestToDTO(matchedGuestRow)
    : access.guestRecord || null;

  const claimedByOther = Boolean(
    matchedGuestDTO?.linkedUserId &&
      matchedGuestDTO.linkedUserId !== currentUser?.id
  );

  const weddingDto = mapWeddingToDTO(wedding);
  const requestedKey = req.nextUrl.searchParams.get("invitation") || matchedGuestDTO?.invitationKey || "overall";
  const selected = await resolveInvitationChoiceForEvent(
    { id: wedding.id, eventTitle: wedding.eventTitle, setup: weddingDto.setup },
    requestedKey
  );
  if (!selected) return NextResponse.json({error:"This invitation card is unavailable. Please contact the host."}, {status:404});

  await trackAnalyticsEvent({
    weddingId: wedding.id,
    eventType: "invitation_opened",
    actorRole: currentUser
      ? access.role === "host"
        ? "host"
        : "guest"
      : "anonymous",
    summary: "Guest opened wedding invitation page",
    metadata: {
      personalizedLink: Boolean(inviteToken),
    },
  });

  const publishedUpdatesCount = access.canViewUpdates ? await prisma.eventUpdate.count({
    where: {
      weddingId: wedding.id,
      publicationStatus: "published",
      ...(!access.canManage ? { OR: invitationAudience(access.invitationGroupId ?? null) } : {}),
    },
  }) : 0;

  const consentGuest = currentUser && matchedGuestDTO?.linkedUserId === currentUser.id
    ? matchedGuestRow || await prisma.guest.findUnique({
        where: { id: matchedGuestDTO.id },
        select: { linkedUserId: true, phone: true, whatsappConsentAt: true, whatsappConsentPhone: true },
      })
    : null;
  return NextResponse.json({
    wedding: {
      id: wedding.id,
      slug: wedding.slug,
      coupleNames: wedding.coupleNames,
      eventTitle: wedding.eventTitle,
      date: wedding.date.toISOString(),
      endDate: wedding.endDate ? wedding.endDate.toISOString() : null,
      venue: wedding.venue,
      description: wedding.description,
      eventType: wedding.eventType,
      moodTheme: weddingDto.moodTheme,
      setup: weddingDto.setup,
      selectedInvitationKey: selected.key,
      selectedInvitationTarget: selected.target,
      selectedInvitationTitle: selected.title,
      selectedCard: selected.card,
    },
    personalizedGuest: matchedGuestDTO
      ? {
          id: matchedGuestDTO.id,
          name: matchedGuestDTO.name,
          email: claimedByOther ? "" : matchedGuestDTO.email || "",
          phone: claimedByOther ? "" : matchedGuestDTO.phone || "",
          inviteToken: matchedGuestDTO.inviteToken,
          rsvpStatus: matchedGuestDTO.rsvpStatus,
          accessStatus: matchedGuestDTO.accessStatus,
          whatsappApprovalOptIn: Boolean(savedWhatsAppConsentNumber(consentGuest, currentUser)),
          whatsappConsentNumber: savedWhatsAppConsentNumber(consentGuest, currentUser),
          rsvpNote: matchedGuestDTO.rsvpNote || "",
          rsvpUpdatedAt: matchedGuestDTO.rsvpUpdatedAt,
          partySize: matchedGuestDTO.partySize,
          plannedArrival: matchedGuestDTO.plannedArrival,
          plannedDeparture: matchedGuestDTO.plannedDeparture,
          sharePlannedDates: matchedGuestDTO.sharePlannedDates,
          isLinkedToUser: Boolean(matchedGuestDTO.linkedUserId),
          isClaimedByViewer: Boolean(
            currentUser && matchedGuestDTO.linkedUserId === currentUser.id
          ),
          claimedByOther,
        }
      : null,
    viewerAccess: {
      isAuthenticated: Boolean(currentUser),
      role: access.role,
      detailedRole: access.detailedRole,
      canViewUpdates: access.canViewUpdates,
      canAccessSocial: access.canAccessSocial,
      canAccessFamily: access.canAccessFamily,
      canManage: access.canManage,
      publishedUpdatesCount,
    },
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { slug: string } }
) {
  try {
    const body = await req.json();
    const currentUser = await getAuthenticatedUserFromCookies();

    const result = await submitSignedInRsvp(currentUser?.id, params.slug, body);

    return NextResponse.json({
      guest: {
        id: result.guest.id,
        name: result.guest.name,
        email: result.guest.email,
        phone: result.guest.phone,
        inviteToken: result.guest.inviteToken,
        rsvpStatus: result.guest.rsvpStatus,
        accessStatus: result.guest.accessStatus,
        whatsappApprovalOptIn: result.guest.whatsappApprovalOptIn,
        rsvpNote: result.guest.rsvpNote,
        rsvpUpdatedAt: result.guest.rsvpUpdatedAt,
        partySize: result.guest.partySize,
        plannedArrival: result.guest.plannedArrival,
        plannedDeparture: result.guest.plannedDeparture,
        sharePlannedDates: result.guest.sharePlannedDates,
      },
      resolutionType: result.resolutionType,
    });
  } catch (err) {
    if (err instanceof GuestRsvpError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof InviteClaimConflictError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 409 }
      );
    }
    const message =
      err instanceof Error ? err.message : "Failed to submit RSVP.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
