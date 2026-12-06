import crypto from "crypto";
import { prisma } from "./prisma";
import { emailsMatch, getWeddingAccess, normalizeEmail } from "./db";
import { validEmail } from "./contact-validation";
import { coAdminEmailConfiguration, sendCoAdminEmail } from "./co-admin-email";

export class CoAdminInvitationError extends Error {}

const WEEK = 7 * 24 * 60 * 60 * 1000;
const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export async function inviteCoAdmin(params: { weddingId: string; actorUserId: string; name: string; email?: string | null }) {
  const access = await getWeddingAccess(params.weddingId, params.actorUserId);
  if (!access.wedding || !access.isOwner) throw new CoAdminInvitationError("Only the event owner can invite co-admins.");
  const email = normalizeEmail(params.email);
  if (!email || !validEmail(email)) throw new CoAdminInvitationError("Enter a valid Google account email for the co-admin.");
  const matched = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  if (matched?.id === access.wedding.ownerUserId) throw new CoAdminInvitationError("This person is already the event owner.");
  if (matched) {
    const membership = await prisma.eventMembership.findUnique({ where: { weddingId_userId: { weddingId: params.weddingId, userId: matched.id } } });
    if (membership?.membershipStatus === "active" && ["host", "co_admin"].includes(membership.role)) throw new CoAdminInvitationError("This person is already a co-admin.");
  }
  await prisma.eventRoleInvite.updateMany({ where: { weddingId: params.weddingId, role: "co_admin", status: "pending", requiresAcceptance: false, email: { equals: email, mode: "insensitive" } }, data: { status: "revoked" } });
  const coAdminKey = `${params.weddingId}:${email}`;
  const invite = await prisma.eventRoleInvite.upsert({
    where: { coAdminKey },
    create: { weddingId: params.weddingId, invitedByUserId: params.actorUserId, name: params.name.trim().slice(0, 120) || email.split("@")[0], email, role: "co_admin", requiresAcceptance: true, coAdminKey, expiresAt: new Date(Date.now() + WEEK) },
    // Re-submitting the same email uses the pending invite and the resend cooldown.
    update: {},
  });
  if (invite.status !== "pending") {
    await prisma.eventRoleInvite.update({ where: { id: invite.id }, data: { status: "pending", acceptedAt: null, emailLastAttemptAt: null, emailStatus: "not_sent", acceptTokenHash: null } });
  }
  const result = await emailCoAdminInvitation(invite.id, params.actorUserId);
  return { activatedImmediately: false, ...result };
}

export async function emailCoAdminInvitation(inviteId: string, actorUserId: string): Promise<{ emailStatus: string }> {
  const invite = await prisma.eventRoleInvite.findUnique({ where: { id: inviteId }, include: { wedding: true, invitedBy: { select: { name: true } } } });
  if (!invite || invite.role !== "co_admin") throw new CoAdminInvitationError("Co-admin invitation not found.");
  if (invite.wedding.ownerUserId !== actorUserId) throw new CoAdminInvitationError("Only the event owner can email co-admin invitations.");
  if (invite.status !== "pending") throw new CoAdminInvitationError("This invitation is no longer pending.");
  if (!invite.requiresAcceptance) {
    return inviteCoAdmin({ weddingId: invite.weddingId, actorUserId, name: invite.name, email: invite.email });
  }
  const config = coAdminEmailConfiguration();
  if (!config.ready) {
    await prisma.eventRoleInvite.update({ where: { id: invite.id }, data: { emailStatus: "not_configured" } });
    return { emailStatus: "not_configured" };
  }
  const attempts = await prisma.eventRoleInvite.count({ where: { weddingId: invite.weddingId, emailLastAttemptAt: { gt: new Date(Date.now() - 3600000) } } });
  if (attempts >= 20) throw new CoAdminInvitationError("Too many organizer emails recently. Please try again later.");
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const attemptId = crypto.randomUUID();
  const claimed = await prisma.eventRoleInvite.updateMany({
    where: { id: invite.id, status: "pending", OR: [{ emailLastAttemptAt: null }, { emailLastAttemptAt: { lt: new Date(Date.now() - 60000) } }] },
    data: { acceptTokenHash: hash(rawToken), emailAttemptId: attemptId, emailLastAttemptAt: new Date(), expiresAt: new Date(Date.now() + WEEK), emailStatus: "sending", emailMessageId: null },
  });
  if (!claimed.count) throw new CoAdminInvitationError("Please wait a minute before sending this invitation again.");
  // Fragment tokens are not sent in page requests or referrers. The page posts the token privately.
  const acceptanceUrl = `${config.origin}/co-admin/accept#token=${rawToken}`;
  try {
    const messageId = await sendCoAdminEmail({ email: invite.email!, name: invite.name, eventTitle: invite.wedding.eventTitle, inviterName: invite.invitedBy.name, acceptanceUrl, attemptId });
    await prisma.eventRoleInvite.updateMany({ where: { id: invite.id, emailAttemptId: attemptId }, data: { emailStatus: "accepted_by_provider", emailMessageId: messageId } });
    return { emailStatus: "accepted_by_provider" };
  } catch {
    await prisma.eventRoleInvite.updateMany({ where: { id: invite.id, emailAttemptId: attemptId }, data: { emailStatus: "unconfirmed" } });
    return { emailStatus: "unconfirmed" };
  }
}

export async function coAdminInvitationForUser(token: string, userId: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new CoAdminInvitationError("This invitation is invalid or expired.");
  const [user, invite] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.eventRoleInvite.findUnique({ where: { acceptTokenHash: hash(token) }, include: { wedding: true, invitedBy: { select: { name: true } } } }),
  ]);
  if (!user || user.accountStatus !== "verified" || !user.googleSub || !user.email) throw new CoAdminInvitationError("Sign in with the invited Google account to accept this invitation.");
  if (!invite || !invite.requiresAcceptance || invite.role !== "co_admin" || invite.status === "revoked") throw new CoAdminInvitationError("This invitation is invalid or expired.");
  if (!emailsMatch(user.email, invite.email)) throw new CoAdminInvitationError("This invitation belongs to a different email. Sign out and use the invited Google account.");
  if (invite.status === "pending" && (!invite.expiresAt || invite.expiresAt.getTime() <= Date.now())) throw new CoAdminInvitationError("This invitation has expired. Ask the event owner to send a new email.");
  if (invite.status === "accepted") {
    const access = await getWeddingAccess(invite.weddingId, userId);
    if (!access.canManage) throw new CoAdminInvitationError("Your organizer access is no longer active. Contact the event owner.");
  }
  return invite;
}

export async function acceptCoAdminInvitation(token: string, userId: string) {
  const invite = await coAdminInvitationForUser(token, userId);
  if (invite.status === "accepted") return { weddingId: invite.weddingId };
  await prisma.$transaction(async tx => {
    const accepted = await tx.eventRoleInvite.updateMany({ where: { id: invite.id, acceptTokenHash: hash(token), status: "pending", expiresAt: { gt: new Date() } }, data: { status: "accepted", acceptedAt: new Date() } });
    if (!accepted.count) throw new CoAdminInvitationError("This invitation is no longer available. Refresh and try again.");
    await tx.eventMembership.upsert({
      where: { weddingId_userId: { weddingId: invite.weddingId, userId } },
      create: { weddingId: invite.weddingId, userId, role: "co_admin", membershipStatus: "active" },
      update: { role: "co_admin", membershipStatus: "active" },
    });
  });
  return { weddingId: invite.weddingId };
}
