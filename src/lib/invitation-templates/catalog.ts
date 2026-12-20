import { formatSubEventTime, type EventSetup } from "../event-setup";
import { formatWeddingDate, type WeddingDTO } from "../types";

export const FLORAL_WEDDING = {
  id: "floral-wedding-v1",
  title: "Floral Wedding",
  artwork: {
    garland: "garland",
    blessing: "blessing",
    garden: "garden",
    haldi: "haldi",
    varmala: "varmala",
  },
} as const;

export type Artwork = keyof typeof FLORAL_WEDDING.artwork;
export type InvitationScene = {
  heading: string;
  kicker: string;
  detail: string;
  seconds: number;
  art: Artwork | "couple" | "rsvp";
  petals?: boolean;
};

export function buildFloralWeddingScenes(
  wedding: Pick<WeddingDTO, "date" | "endDate" | "venue">,
  setup: EventSetup,
  target: string,
): InvitationScene[] {
  const couple = `${setup.groomName.trim()} & ${setup.brideName.trim()}`;
  const ceremonies = setup.subEvents
    .filter((ceremony) => ceremony.id === target || target === "overall")
    .sort((first, second) => first.from.localeCompare(second.from));
  const firstDate = formatWeddingDate(wedding.date);
  const lastDate = formatWeddingDate(wedding.endDate);
  const dates = firstDate && lastDate && firstDate !== lastDate ? `${firstDate} – ${lastDate}` : firstDate;

  if (!setup.groomName.trim() || !setup.brideName.trim() || !dates || !wedding.venue.trim()) {
    throw new Error("Add both names, the wedding date and venue in Event Setup first.");
  }
  if ((target !== "overall" && ceremonies.length === 0) ||
      ceremonies.some((ceremony) => !ceremony.name.trim() || !formatSubEventTime(ceremony.from))) {
    throw new Error("Add the ceremony name and start time in Event Setup first.");
  }

  return [
    { heading: "You're invited", kicker: "With love and blessings", detail: "", seconds: 3, art: "blessing" },
    { heading: couple, kicker: "Celebrate with us", detail: target === "overall" ? dates : "", seconds: 5, art: "couple", petals: true },
    ...ceremonies.map((ceremony): InvitationScene => {
      const haldi = /\bhaldi\b/i.test(ceremony.name);
      const weddingRitual = /\b(varmala|jaimala|shaadi|wedding)\b/i.test(ceremony.name);
      return {
        heading: ceremony.name,
        kicker: "Join us for",
        detail: formatSubEventTime(ceremony.from),
        seconds: 4,
        art: haldi ? "haldi" : weddingRitual ? "varmala" : "garden",
        petals: haldi,
      };
    }),
    { heading: wedding.venue.trim(), kicker: "See you there", detail: "Scan to RSVP", seconds: 7, art: "rsvp" },
  ];
}

export function invitationTemplateLink(origin: string, slug: string, key: string): string {
  const url = new URL(`/invite/${encodeURIComponent(slug)}`, origin);
  url.searchParams.set("invitation", key);
  return url.toString();
}
