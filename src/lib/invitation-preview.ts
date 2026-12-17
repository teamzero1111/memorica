import { invitationOptions, normalizeEventSetup, type EventMedia, type EventSetup } from "./event-setup";

export type InvitationPreviewModel = {
  eventTitle: string; eventType?: string; date: string; endDate?: string | null;
  venue: string; description?: string | null; setup: EventSetup; selectedInvitationKey?: string;
  selectedInvitationTarget?: string | null;
  previewCard?: EventMedia | null; previewTitle?: string | null;
};

function normalizePreviewCard(value: unknown): EventMedia | null {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid invitation preview.");
  const card = value as Record<string, unknown>;
  if (typeof card.id !== "string" || !/^[a-z0-9]+$/.test(card.id) || typeof card.name !== "string" || typeof card.mime !== "string") {
    throw new Error("Invalid invitation preview.");
  }
  return { id: card.id, name: card.name.slice(0, 255), mime: card.mime };
}

export function normalizeInvitationPreview(value: unknown): InvitationPreviewModel {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid invitation preview.");
  const input = value as Record<string, unknown>;
  for (const key of ["eventTitle", "date", "venue"]) {
    if (typeof input[key] !== "string") throw new Error("Invalid invitation preview.");
  }
  for (const key of ["eventType", "endDate", "description", "selectedInvitationKey", "selectedInvitationTarget", "previewTitle"]) {
    if (input[key] != null && typeof input[key] !== "string") throw new Error("Invalid invitation preview.");
  }
  const setup = normalizeEventSetup(input.setup);
  const previewCard = normalizePreviewCard(input.previewCard);
  const previewTitle = typeof input.previewTitle === "string" ? input.previewTitle.slice(0, 160) : null;
  const selectedInvitationKey = (input.selectedInvitationKey as string) || "overall";
  if (selectedInvitationKey.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(selectedInvitationKey)) {
    throw new Error("Invalid invitation preview.");
  }
  const selectedInvitationTarget =
    typeof input.selectedInvitationTarget === "string"
      ? input.selectedInvitationTarget
      : selectedInvitationKey === "overall" || setup.subEvents.some((sub) => sub.id === selectedInvitationKey)
      ? selectedInvitationKey
      : "overall";
  if (
    selectedInvitationTarget !== "overall" &&
    (!/^[a-zA-Z0-9_-]{1,100}$/.test(selectedInvitationTarget) ||
      !setup.subEvents.some((sub) => sub.id === selectedInvitationTarget))
  ) {
    throw new Error("Invalid invitation preview.");
  }
  // Draft overall previews may have no photo yet. A ceremony must match a real
  // invitation choice so the preview never silently falls back to another card,
  // unless an explicit unsaved library card is supplied.
  if (!previewCard && selectedInvitationKey !== "overall" && !invitationOptions({eventTitle:input.eventTitle as string,setup}).some(choice => choice.key === selectedInvitationKey)) {
    throw new Error("This ceremony invitation is unavailable.");
  }
  return {
    eventTitle: input.eventTitle as string,
    eventType: (input.eventType as string) || "Wedding",
    date: input.date as string,
    endDate: input.endDate as string | null | undefined,
    venue: input.venue as string,
    description: input.description as string | null | undefined,
    setup, selectedInvitationKey, selectedInvitationTarget, previewCard, previewTitle,
  };
}
