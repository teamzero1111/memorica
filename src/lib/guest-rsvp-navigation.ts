export function rsvpReturnPath(href: string, event?: { slug: string; invitationKey: string }): string {
  const url = new URL(href, "https://memorica.invalid");
  const query = new URLSearchParams({ view: "invited", rsvp: "confirm" });
  const slug = event?.slug || (url.pathname.startsWith("/invite/") ? url.pathname.split("/")[2] : "");
  if (slug) query.set("rsvpEvent", slug);
  query.set("rsvpInvitation", event?.invitationKey || url.searchParams.get("invitation") || "overall");
  return "/?" + query;
}
