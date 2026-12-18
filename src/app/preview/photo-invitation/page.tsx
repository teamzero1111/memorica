"use client";
import { useEffect, useState } from "react";
import { normalizeInvitationPreview, type InvitationPreviewModel } from "@/lib/invitation-preview";
import { WeddingEnvelope } from "@/components/invitations/WeddingEnvelope";
import InvitationContents from "@/components/invitations/InvitationContents";
import GuestSignInBanner from "@/components/invitations/GuestSignInBanner";
import GuestRsvp from "@/components/invitations/GuestRsvp";

export default function PhotoInvitationPreviewPage() {
  const [event, setEvent] = useState<InvitationPreviewModel | null>(null);
  useEffect(() => {
    function receive(input: MessageEvent) {
      if (input.origin !== window.location.origin || input.source !== window.parent || input.data?.type !== "memorica-photo-preview") return;
      try { setEvent(normalizeInvitationPreview(input.data.model)); } catch { /* Ignore invalid preview messages. */ }
    }
    window.addEventListener("message", receive);
    window.parent.postMessage({type:"memorica-preview-ready"}, window.location.origin);
    return () => window.removeEventListener("message", receive);
  }, []);
  if (!event) return <p className="p-8 text-center text-sm text-stone-600">Open the guest preview from your event’s invitation editor or sending screen.</p>;
  return <WeddingEnvelope enabled={event.eventType === "Wedding"} brideName={event.setup.brideName || "Bride"} groomName={event.setup.groomName || "Groom"}>
    <InvitationContents event={event} topContent={<GuestSignInBanner preview canViewUpdates={false}/>}><GuestRsvp eventDate={event.date} eventEndDate={event.endDate} preview slug="preview" invitationKey={event.selectedInvitationKey || "overall"} guest={null} revealed canViewUpdates={false} onSaved={async () => undefined}/></InvitationContents>
  </WeddingEnvelope>;
}
