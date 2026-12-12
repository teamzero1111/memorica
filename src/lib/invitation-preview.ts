import { invitationOptions, normalizeEventSetup, type EventSetup } from "./event-setup";

export type InvitationPreviewModel = {
  eventTitle: string; eventType?: string; date: string; endDate?: string | null;
  venue: string; description?: string | null; setup: EventSetup; selectedInvitationKey?: string;
};

export function normalizeInvitationPreview(value: unknown): InvitationPreviewModel {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid invitation preview.");
  const input = value as Record<string, unknown>;
  for (const key of ["eventTitle", "date", "venue"]) {
    if (typeof input[key] !== "string") throw new Error("Invalid invitation preview.");
  }
  for (const key of ["eventType", "endDate", "description", "selectedInvitationKey"]) {
    if (input[key] != null && typeof input[key] !== "string") throw new Error("Invalid invitation preview.");
  }
  const setup = normalizeEventSetup(input.setup);
  const selectedInvitationKey = (input.selectedInvitationKey as string) || "overall";
  // Draft overall previews may have no photo yet. A ceremony must match a real
  // invitation choice so the preview never silently falls back to another card.
  if (selectedInvitationKey !== "overall" && !invitationOptions({eventTitle:input.eventTitle as string,setup}).some(choice => choice.key === selectedInvitationKey)) {
    throw new Error("This ceremony invitation is unavailable.");
  }
  return {
    eventTitle: input.eventTitle as string,
    eventType: (input.eventType as string) || "Wedding",
    date: input.date as string,
    endDate: input.endDate as string | null | undefined,
    venue: input.venue as string,
    description: input.description as string | null | undefined,
    setup, selectedInvitationKey,
  };
}
