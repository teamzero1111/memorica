import {
  MAX_MUSIC_CLIP_SECONDS,
  MAX_MUSIC_START_SECONDS,
  MIN_MUSIC_CLIP_SECONDS,
  MUSIC_UPLOAD_MIME,
  builtinMusicTrack,
  type InvitationMusic,
} from "./invitation-music";

export const EVENT_TYPES = [
  "Birthday",
  "Anniversary",
  "Housewarming / Griha Pravesh",
  "Wedding",
  "Engagement",
  "Baby Shower",
  "Festival Gathering",
  "Family Reunion",
  "Office outing",
  "Conference meeting",
  "Other",
];
// Keep the full catalogue for existing events and future occasion support.
export const AVAILABLE_EVENT_TYPES = ["Wedding"] as const;

export interface EventMedia { id: string; name: string; mime: string }
export interface SubEvent { id: string; name: string; from: string; to: string; remarks: string; card: EventMedia | null; useOverallInvitation?: boolean }
export interface EventSetup {
  invitationDesign?: "uploaded" | "photo-envelope";
  photoFit?: "contain" | "cover";
  groomName: string;
  brideName: string;
  invitationMode: "universal" | "specific";
  subEvents: SubEvent[];
  partnerOneMother: string;
  partnerOneFather: string;
  partnerTwoMother: string;
  partnerTwoFather: string;
  coupleHashtag: string;
  otherHashtags: string;
  card: EventMedia | null;
  photos: EventMedia[];
  music: InvitationMusic | null;
}
export const EMPTY_SETUP: EventSetup = {
  groomName: "", brideName: "",
  invitationMode: "universal", subEvents: [],
  partnerOneMother: "", partnerOneFather: "", partnerTwoMother: "", partnerTwoFather: "",
  coupleHashtag: "", otherHashtags: "", card: null, photos: [], music: null,
};
export function normalizeEventSetup(value: unknown): EventSetup {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid event details.");
  const input = value as Record<string, unknown>;
  const result = { ...EMPTY_SETUP };
  if (input.invitationDesign !== undefined) {
    if (!["uploaded", "photo-envelope"].includes(String(input.invitationDesign))) throw new Error("Choose a supported invitation design.");
    result.invitationDesign = input.invitationDesign as EventSetup["invitationDesign"];
  }
  if (input.photoFit !== undefined) {
    if (!["contain", "cover"].includes(String(input.photoFit))) throw new Error("Choose a supported photo framing.");
    result.photoFit = input.photoFit as EventSetup["photoFit"];
  }
  for (const key of ["groomName", "brideName", "partnerOneMother", "partnerOneFather", "partnerTwoMother", "partnerTwoFather", "coupleHashtag", "otherHashtags"] as const) {
    if (input[key] !== undefined && typeof input[key] !== "string") throw new Error("Invalid event details.");
    result[key] = String(input[key] || "").trim().slice(0, 500);
  }
  function media(value: unknown): EventMedia {
    const m = value as EventMedia;
    if (!m || typeof m.id !== "string" || !/^[a-z0-9]+$/.test(m.id) || typeof m.name !== "string" || typeof m.mime !== "string") throw new Error("Invalid uploaded media.");
    return { id: m.id, name: m.name.slice(0, 255), mime: m.mime };
  }
  if (input.invitationMode !== undefined && !["universal", "specific"].includes(String(input.invitationMode))) throw new Error("Choose a valid invitation mode.");
  result.invitationMode = input.invitationMode === "specific" ? "specific" : "universal";
  if (input.subEvents !== undefined && !Array.isArray(input.subEvents)) throw new Error("Invalid sub-events.");
  const entries = (input.subEvents || []) as unknown[];
  if (entries.length > 50) throw new Error("You can add up to 50 sub-events.");
  const ids = new Set<string>();
  result.subEvents = entries.map(value => {
    const entry = value as Record<string, unknown>;
    if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(entry.id) || entry.id === "overall" || ids.has(entry.id)) throw new Error("Invalid or duplicate sub-event.");
    ids.add(entry.id);
    for (const key of ["name", "from", "to", "remarks"]) if (typeof entry[key] !== "string") throw new Error("Invalid sub-event details.");
    const from = String(entry.from), to = String(entry.to);
    for (const time of [from, to].filter(Boolean)) if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) || !Number.isFinite(Date.parse(time + "Z")) || new Date(time + "Z").toISOString().slice(0,16) !== time) throw new Error("Choose a valid date and time for each sub-event.");
    if (from && to && to < from) throw new Error("A sub-event’s To date and time must be on or after From.");
    if (entry.useOverallInvitation !== undefined && typeof entry.useOverallInvitation !== "boolean") throw new Error("Choose whether to use the overall invitation.");
    return {useOverallInvitation: (entry.useOverallInvitation as boolean | undefined) ?? (result.invitationMode === "universal"), id:entry.id,name:String(entry.name).trim().slice(0,160),from,to,remarks:String(entry.remarks).trim().slice(0,2000),card:entry.card ? media(entry.card) : null};
  });
  result.card = input.card ? media(input.card) : null;
  if (input.photos !== undefined && !Array.isArray(input.photos)) throw new Error("Invalid couple photos.");
  result.photos = (Array.isArray(input.photos) ? input.photos : []).slice(0, 8).map(media);
  if (input.music !== undefined && input.music !== null) {
    if (typeof input.music !== "object" || Array.isArray(input.music)) throw new Error("Invalid background music.");
    const raw = input.music as Record<string, unknown>;
    const source = raw.source;
    if (source !== "library" && source !== "upload") throw new Error("Choose background music from the library or upload an MP3.");
    const startSeconds = raw.startSeconds;
    const clipSeconds = raw.clipSeconds;
    if (typeof startSeconds !== "number" || !Number.isInteger(startSeconds) || startSeconds < 0 || startSeconds > MAX_MUSIC_START_SECONDS) {
      throw new Error("Choose where the background music starts.");
    }
    if (typeof clipSeconds !== "number" || !Number.isInteger(clipSeconds) || clipSeconds < MIN_MUSIC_CLIP_SECONDS || clipSeconds > MAX_MUSIC_CLIP_SECONDS) {
      throw new Error("Choose a background music length between 1 second and 10 minutes.");
    }
    if (typeof raw.loop !== "boolean") throw new Error("Choose whether the background music loops.");
    if (source === "library") {
      const trackId = typeof raw.trackId === "string" ? raw.trackId : "";
      if (!builtinMusicTrack(trackId)) throw new Error("Choose an available background song.");
      result.music = { source, trackId, asset: null, startSeconds, clipSeconds, loop: raw.loop };
    } else {
      if (!raw.asset) throw new Error("Upload an MP3 file for background music.");
      const asset = media(raw.asset);
      if (asset.mime !== MUSIC_UPLOAD_MIME) throw new Error("Background music must be an MP3 file.");
      result.music = { source, trackId: null, asset, startSeconds, clipSeconds, loop: raw.loop };
    }
  } else if (input.music === null) {
    result.music = null;
  }
  return result;
}
export function parseEventSetup(raw: string): EventSetup {
  try { return normalizeEventSetup(JSON.parse(raw)); } catch { return { ...EMPTY_SETUP, photos: [] }; }
}
export function missingEventDetails(event: { eventType: string; coupleNames: string; date: string; endDate?: string | null; venue: string; description?: string | null; setup: EventSetup }): string[] {
  const missing: string[] = [];
  if (!event.date || !event.endDate) missing.push("Event date range");
  if (!event.venue.trim()) missing.push("Venue");
  if (event.eventType === "Wedding") {
    if (!event.setup.groomName.trim()) missing.push("Groom’s name");
    if (!event.setup.brideName.trim()) missing.push("Bride’s name");
  }
  for (const [index, sub] of event.setup.subEvents.map((sub, index) => [index, sub] as const)) {
    if (!sub.name.trim() || !sub.from || !sub.to) missing.push(`Sub-event ${index + 1}: name and date/time range`);
    else if (sub.to < sub.from || sub.from.slice(0,10) < event.date.slice(0,10) || sub.to.slice(0,10) > (event.endDate || event.date).slice(0,10)) missing.push(`Sub-event ${index + 1}: dates within the event range`);
  }
  if (!overallInvitationCard(event.setup)) missing.push(event.setup.invitationDesign === "photo-envelope" ? "Invitation cover photo" : "Overall invitation card");
  if (event.setup.invitationDesign === "photo-envelope" && event.setup.photos.some(photo => !photo.mime.startsWith("image/"))) missing.push("Invitation photos must be images");
  for (const [index, sub] of event.setup.subEvents.map((sub, index) => [index, sub] as const)) {
    if (!usesOverallInvitation(event.setup, sub) && !sub.card) missing.push(`Invitation card: ${sub.name || `Sub-event ${index + 1}`}`);
  }
  return missing;
}

// Older saved events keep their global mode until a ceremony gets an explicit choice.
export function usesOverallInvitation(setup: EventSetup, sub: SubEvent): boolean {
  return sub.useOverallInvitation ?? setup.invitationMode === "universal";
}

export function overallInvitationCard(setup: EventSetup): EventMedia | null {
  return setup.invitationDesign === "photo-envelope" ? setup.photos[0] || null : setup.card;
}

export function invitationOptions(event: { eventTitle: string; setup: EventSetup }): {key:string;title:string;card:EventMedia}[] {
  const options: {key:string;title:string;card:EventMedia}[] = [];
  const overall = overallInvitationCard(event.setup);
  if (overall) options.push({key:"overall",title:event.eventTitle,card:overall});
  for (const sub of event.setup.subEvents) {
    const card = usesOverallInvitation(event.setup, sub) ? overall : sub.card;
    if (card && sub.name) options.push({key:sub.id,title:sub.name,card});
  }
  return options;
}
export function validateSubEventDates(setup: EventSetup, from: Date, to: Date | null) {
  for (const sub of setup.subEvents) {
    if ((sub.from && sub.from.slice(0,10) < from.toISOString().slice(0,10)) || (sub.to && to && sub.to.slice(0,10) > to.toISOString().slice(0,10))) throw new Error(`${sub.name || "Sub-event"} must fall within the overall event date range.`);
  }
}
export function formatSubEventTime(value: string): string {
  const date = new Date(value + "Z");
  return Number.isFinite(date.getTime()) ? date.toLocaleString("en-US", {month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"UTC"}) : "";
}
