import type { RsvpStatus } from "./types";

export type RsvpDraft = { response: Exclude<RsvpStatus, "pending"> | null; savedAt: number };
export function readRsvpDraft(key: string): RsvpDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!value || typeof value.savedAt !== "number" || Date.now() - value.savedAt > 30 * 60 * 1000 || value.savedAt > Date.now()) return null;
    if (!["yes", "no", "maybe", null].includes(value.response)) return null;
    return { response: value.response, savedAt: value.savedAt };
  } catch { return null; }
}
export function writeRsvpDraft(key: string, draft: RsvpDraft) {
  try { sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* Sign-in remains available if storage is blocked. */ }
}
