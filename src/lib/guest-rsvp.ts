import { lockGuestGroup } from "./invitation-groups";
import { arrivalDateBounds } from "./arrival-date";
import { prisma } from "./prisma";
import { submitGuestRsvp } from "./db";
import { validPhone, normalizeWhatsAppPhone } from "./contact-validation";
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
  for (const key of ["inviteToken", "invitationKey", "plannedArrival"]) {
    if (body[key] != null && typeof body[key] !== "string") throw new Error("Invalid RSVP details.");
  }
  const attending = body.rsvpStatus === "yes";
  // Older invitation tabs may still submit dates. A response from the current
  // form omits those fields and leaves any saved travel details in place.
  const legacyArrival = "plannedArrival" in body || "arrivalLater" in body;
  const arrival = attending && body.arrivalLater !== true ? body.plannedArrival as string | null | undefined : null;
  if (legacyArrival && attending && !arrival && body.arrivalLater !== true) throw new Error("Choose an arrival date or confirm your arrival date later.");
  for (const value of [arrival]) {
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
      throw new Error("Choose a valid arrival date.");
    }
  }
  if (body.whatsappOptIn !== undefined && typeof body.whatsappOptIn !== "boolean") throw new Error("Choose whether to receive event notifications.");
  if (body.whatsappOptInPhone !== undefined &&
      normalizeWhatsAppPhone(typeof body.whatsappOptInPhone === "string" ? body.whatsappOptInPhone : null) !== normalizeWhatsAppPhone(user.whatsappPhone)) {
    throw new GuestRsvpError("Your WhatsApp number changed. Check your contact details and choose again.", 409, "whatsapp_number_changed");
  }
  const event = await prisma.wedding.findFirst({ where: { OR: [{slug}, {id:slug}] }, select: { id: true, date: true, endDate: true } });
  if (!event) throw new Error("Wedding invitation not found.");
  const bounds = arrivalDateBounds(event.date.toISOString(), event.endDate?.toISOString());
  if (arrival && bounds && (arrival < bounds.min || arrival > bounds.max)) {
    throw new GuestRsvpError("Choose an arrival date within the 10 days leading up to and including the last day of the event.", 400, "arrival_out_of_range");
  }
  return prisma.$transaction(async tx => {
    await lockGuestGroup(tx, event.id, user.id);
    return submitGuestRsvp({
    weddingSlugOrId: slug,
    inviteToken: body.inviteToken as string | undefined,
    invitationKey: body.invitationKey as string | undefined,
    name: user.name, email: user.email, phone: user.whatsappPhone,
    authenticatedUserId: user.id, verifiedContactOnly: true,
    rsvpStatus: body.rsvpStatus as RsvpStatus,
    whatsappOptIn: body.whatsappOptIn as boolean | undefined,
    ...(legacyArrival ? {
      plannedArrival: arrival || null, plannedDeparture: null,
      sharePlannedDates: attending && Boolean(arrival) && body.sharePlannedDates === true,
    } : {}),
    }, tx);
  }, { timeout: 15000 });
}
