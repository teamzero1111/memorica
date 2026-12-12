"use client";
import { useEffect, useState } from "react";
import { invitationOptions } from "@/lib/event-setup";
import { normalizeInvitationPreview } from "@/lib/invitation-preview";
import { formatWeddingDate } from "@/lib/types";
import { MediaPreview } from "@/components/EventSetupForm";
import { InvitationPhotoGallery, PhotoInvitationDetails, type PhotoInvitationModel } from "@/components/invitations/PhotoInvitationDetails";
import { InvitationUpdatesPrompt, RoyalInvitationHero, WeddingEnvelope } from "@/components/invitations/WeddingEnvelope";
import styles from "@/components/invitations/WeddingEnvelope.module.css";

export default function PhotoInvitationPreviewPage() {
  const [event,setEvent] = useState<PhotoInvitationModel | null>(null);
  const [message,setMessage] = useState("");
  useEffect(() => {
    function receive(input: MessageEvent) {
      if (input.origin!==window.location.origin || input.source!==window.parent || input.data?.type!=="memorica-photo-preview") return;
      try { setEvent(normalizeInvitationPreview(input.data.model)); setMessage(""); } catch { /* Ignore invalid preview messages. */ }
    }
    window.addEventListener("message",receive);
    window.parent.postMessage({type:"memorica-preview-ready"},window.location.origin);
    return () => window.removeEventListener("message",receive);
  }, []);
  if (!event) return <p className="p-8 text-center text-sm text-stone-600">Open the guest preview from your event’s invitation editor or sending screen.</p>;
  const choice = invitationOptions(event).find(item => item.key === event.selectedInvitationKey);
  const photoDesign = event.setup.invitationDesign === "photo-envelope";
  const cover = photoDesign ? choice?.card.mime.startsWith("image/") ? choice.card : event.setup.photos[0] : null;
  const wedding = event.eventType === "Wedding";
  return <WeddingEnvelope enabled={wedding} brideName={event.setup.brideName || "Bride"} groomName={event.setup.groomName || "Groom"}><article className={styles.preview}>
    {wedding ? <RoyalInvitationHero brideName={event.setup.brideName || "Bride"} groomName={event.setup.groomName || "Groom"} dateLabel={event.date ? formatWeddingDate(event.date) : undefined} photo={cover} photoFit={event.setup.photoFit} photoPlaceholder={photoDesign && !cover}/> : <h1 className="bg-emerald-900 p-8 text-center font-serif text-3xl text-white">{event.eventTitle}</h1>}
    <div className={styles.previewBody}>
      <h2 className="mb-6 text-center font-serif text-xl text-emerald-950">{choice?.title || event.eventTitle}</h2>
      {choice && (!photoDesign || !choice.card.mime.startsWith("image/")) && <MediaPreview asset={choice.card}/>}
      <PhotoInvitationDetails event={event}/><InvitationPhotoGallery setup={event.setup} coverId={cover?.id}/>
      {event.description && <p className={styles.previewIntro}>{event.description}</p>}
      <section className="my-6 rounded-2xl border border-stone-200 p-5 text-center"><h2 className="font-serif text-2xl">Will you celebrate with us?</h2><div className="mt-4 flex justify-center gap-3">{["Yes","No"].map(answer => <button key={answer} type="button" onClick={() => setMessage(`${answer} selected in preview. No RSVP was saved.`)} className="min-h-11 rounded-xl border border-emerald-700 px-5 text-emerald-900">{answer}</button>)}</div><p className="mt-3 text-xs text-stone-500">Guest preview only · no response is recorded</p></section>
      <InvitationUpdatesPrompt onSignIn={() => setMessage("In the guest invitation, this opens Google sign-in for private updates. Viewing the invitation does not require an account.")}/>
      {message && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
    </div></article></WeddingEnvelope>;
}
