import { formatSubEventTime, type EventSetup } from "../event-setup";
import { formatWeddingDate, type WeddingDTO } from "../types";

export const FLORAL_WEDDING = {
  id: "floral-wedding-v2",
  title: "Floral Wedding",
  artwork: ["opening", "birthplaces", "family", "haldi", "varmala", "agni", "phere", "closing", "corner"],
} as const;

export type Artwork = typeof FLORAL_WEDDING.artwork[number];
type RitualArtwork = Extract<Artwork, "haldi" | "varmala" | "agni" | "phere" | "closing">;

export const FAMILY_FIELDS = [
  ["partnerOneMother", "Groom’s mother"],
  ["partnerOneFather", "Groom’s father"],
  ["partnerTwoMother", "Bride’s mother"],
  ["partnerTwoFather", "Bride’s father"],
] as const;

export type InvitationParents = Pick<EventSetup, typeof FAMILY_FIELDS[number][0]>;

export type InvitationExtras = {
  parents?: InvitationParents | null;
  groomBirthplace?: string;
  brideBirthplace?: string;
  venueAddress?: string;
};

type SceneContent = {
  heading: string;
  detail: string;
  seconds: number;
  petals?: boolean;
};

export type InvitationScene = SceneContent & (
  | { art: "opening" | RitualArtwork }
  | { art: "couple"; names: [string, string] }
  | { art: "rsvp"; address: string; names: string; hashtag: string }
  | { art: "family" | "birthplaces"; entries: { label: string; text: string }[] }
);

export function invitationCeremonies(setup: EventSetup, target: string) {
  return setup.subEvents
    .filter((ceremony) => ceremony.id === target || target === "overall")
    .sort((first, second) => first.from.localeCompare(second.from));
}

export function buildFloralWeddingScenes(
  wedding: Pick<WeddingDTO, "date" | "endDate" | "venue">,
  setup: EventSetup,
  target: string,
  extras: InvitationExtras = {},
): InvitationScene[] {
  const groom = setup.groomName.trim();
  const bride = setup.brideName.trim();
  const couple = `${groom} & ${bride}`;
  const ceremonies = invitationCeremonies(setup, target);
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

  const parents = extras.parents === undefined ? setup : extras.parents;
  const familyEntries = parents ? [
    { label: groom, text: [parents.partnerOneFather, parents.partnerOneMother].map((name) => name?.trim()).filter(Boolean).join(" & ") },
    { label: bride, text: [parents.partnerTwoFather, parents.partnerTwoMother].map((name) => name?.trim()).filter(Boolean).join(" & ") },
  ] : [];
  const birthplaces = [
    { label: groom, text: extras.groomBirthplace?.trim() ?? "" },
    { label: bride, text: extras.brideBirthplace?.trim() ?? "" },
  ].filter(({ text }) => text);
  const extraAddress = extras.venueAddress?.trim() ?? "";
  const address = extraAddress.toLowerCase() === wedding.venue.trim().toLowerCase() ? "" : extraAddress;
  const optionalScenes: InvitationScene[] = [];
  if (birthplaces.length) optionalScenes.push({
    heading: "Birthplaces", detail: "", seconds: 5, art: "birthplaces", entries: birthplaces,
  });
  if (familyEntries.some(({ text }) => text)) optionalScenes.push({
    heading: "Together with their families", detail: "", seconds: 7, art: "family", entries: familyEntries,
  });

  return [
    { heading: "Wedding Invitation", detail: "", seconds: 4, art: "opening" },
    { heading: couple, names: [groom, bride], detail: target === "overall" ? dates : "", seconds: 6, art: "couple", petals: true },
    ...optionalScenes,
    ...ceremonies.flatMap((ceremony): InvitationScene[] => {
      const detail = formatSubEventTime(ceremony.from);
      const title = ceremony.name;
      const chapter = (art: RitualArtwork, seconds: number, petals = false): InvitationScene => ({
        heading: title, detail, seconds, art, petals,
      });
      if (/\bhaldi\b/i.test(title)) return [chapter("haldi", 5, true)];
      if (/\b(varmala|jaimala)\b/i.test(title)) return [chapter("varmala", 4)];
      if (/\b(agni|havan)\b/i.test(title)) return [chapter("agni", 3)];
      if (/\b(phere|saptapadi)\b/i.test(title)) return [chapter("phere", 4, true)];
      if (/\b(shaadi|wedding)\b/i.test(title)) {
        const hasOwnRitual = ceremonies.some((item) => /\b(varmala|jaimala|agni|havan|phere|saptapadi)\b/i.test(item.name));
        return hasOwnRitual ? [chapter("varmala", 4)] :
          [chapter("varmala", 4), chapter("agni", 3), chapter("phere", 4, true)];
      }
      return [chapter("closing", 4)];
    }),
    { heading: wedding.venue.trim(), detail: "Scan to RSVP", seconds: 8, art: "rsvp", address, names: couple, hashtag: setup.coupleHashtag?.trim() ?? "" },
  ];
}

export function invitationTemplateLink(origin: string, slug: string, key: string): string {
  const url = new URL(`/invite/${encodeURIComponent(slug)}`, origin);
  url.searchParams.set("invitation", key);
  return url.toString();
}
