import { prisma } from "./prisma";
import { submitGuestRsvp } from "./db";
import { validPhone } from "./contact-validation";
import type { RsvpStatus } from "./types";

export class GuestRsvpError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

/** The public RSVP boundary: identity comes only from the authenticated account. */
export async function submitSignedInRsvp(userId: string | undefined, slug: string, input: unknown) {
  if (!userId) throw new GuestRsvpError("Sign in with Google to submit your RSVP.", 401, "sign_in_required");
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.googleSub || !user.email || user.accountStatus !== "verified") {
    throw new GuestRsvpError("Sign in with Google to submit your RSVP.", 401, "sign_in_required");
  }
  if (!user.name.trim() || !validPhone(user.whatsappPhone || "")) {
    throw new GuestRsvpError("Add your name and WhatsApp number to continue.", 422, "profile_required");
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid RSVP.");
  const body = input as Record<string, unknown>;
  if (!["yes", "no", "maybe"].includes(body.rsvpStatus as string)) throw new Error("Choose Yes, No or Maybe.");
  for (const key of ["inviteToken", "invitationKey", "plannedArrival", "plannedDeparture"]) {
    if (body[key] != null && typeof body[key] !== "string") throw new Error("Invalid RSVP details.");
  }
  const attending = body.rsvpStatus === "yes";
  const arrival = attending ? body.plannedArrival as string | null | undefined : null;
  const departure = attending ? body.plannedDeparture as string | null | undefined : null;
  if (Boolean(arrival) !== Boolean(departure)) throw new Error("Choose both travel dates, or confirm them later.");
  for (const value of [arrival, departure]) {
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
      throw new Error("Choose valid arrival and departure dates.");
    }
  }
  return submitGuestRsvp({
    weddingSlugOrId: slug,
    inviteToken: body.inviteToken as string | undefined,
    invitationKey: body.invitationKey as string | undefined,
    name: user.name, email: user.email, phone: user.whatsappPhone,
    authenticatedUserId: user.id, verifiedContactOnly: true,
    rsvpStatus: body.rsvpStatus as RsvpStatus,
    plannedArrival: arrival || null, plannedDeparture: departure || null,
    sharePlannedDates: body.sharePlannedDates === true,
  });
}
