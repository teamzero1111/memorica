export function rsvpReturnPath(href: string): string {
  const url = new URL(href, "https://memorica.invalid");
  url.searchParams.set("rsvp", "confirm");
  url.hash = "rsvp";
  return url.pathname + url.search + url.hash;
}
