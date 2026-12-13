import type { RsvpStatus } from "./types";

export type RsvpDraft = { response: Exclude<RsvpStatus, "pending"> | null; arrival: string; datesLater: boolean; shareDates: boolean; savedAt: number };
export function readRsvpDraft(key: string): RsvpDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!value || typeof value.savedAt !== "number" || Date.now() - value.savedAt > 30 * 60 * 1000 || value.savedAt > Date.now()) return null;
    if (!["yes", "no", "maybe", null].includes(value.response) || typeof value.arrival !== "string" || typeof value.datesLater !== "boolean" || typeof value.shareDates !== "boolean") return null;
    return { response: value.response, arrival: value.arrival, datesLater: value.datesLater, shareDates: value.shareDates, savedAt: value.savedAt };
  } catch { return null; }
}
export function writeRsvpDraft(key: string, draft: RsvpDraft) {
  try { sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* Sign-in remains available if storage is blocked. */ }
}
