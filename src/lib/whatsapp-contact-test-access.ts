import { getAuthenticatedUserFromCookies } from "@/lib/auth";
import { getWeddingAccess } from "@/lib/db";
import { validEmail } from "@/lib/contact-validation";
import { CONTACT_TEST_EVENT_ID } from "@/lib/whatsapp-contact-test";

export async function contactTestAccess(eventId: string) {
  if (eventId !== CONTACT_TEST_EVENT_ID) return null;
  const user = await getAuthenticatedUserFromCookies();
  if (!user || user.accountStatus !== "verified" || !user.googleSub || !user.email || !validEmail(user.email)) return null;
  const access = await getWeddingAccess(eventId, user.id);
  // This pilot is restricted to this event's owner, not the general host journey.
  return access.isOwner && access.wedding ? { user, wedding: access.wedding } : null;
}
