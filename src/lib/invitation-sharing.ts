export function invitationShareUrl(origin: string, slug: string, linkKey: string) {
  const url = new URL(`/invite/${slug}`, origin);
  if (linkKey !== "overall") url.searchParams.set("invitation", linkKey);
  return url.toString();
}

export function invitationWhatsAppUrl(eventTitle: string, url: string) {
  const text = `You’re invited to ${eventTitle}!\n${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
