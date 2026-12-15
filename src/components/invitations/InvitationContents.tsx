"use client";

import type { ReactNode } from "react";
import { MediaPreview } from "@/components/EventSetupForm";
import { invitationOptions } from "@/lib/event-setup";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";
import { RoyalInvitationHero } from "./WeddingEnvelope";
import { InvitationPhotoGallery, PhotoInvitationDetails } from "./PhotoInvitationDetails";
import styles from "./WeddingEnvelope.module.css";

export default function InvitationContents({ event, guestName, children, topContent }: { event: InvitationPreviewModel; guestName?: string; children?: ReactNode; topContent?: ReactNode }) {
  const choice = invitationOptions(event).find(item => item.key === (event.selectedInvitationKey || "overall"));
  const photoAlreadyInGallery = event.setup.invitationDesign === "photo-envelope" && event.setup.photos.some(photo => photo.id === choice?.card.id);
  return <article className={styles.preview}>
    {topContent}
    {(!event.eventType || event.eventType === "Wedding")
      ? <RoyalInvitationHero brideName={event.setup.brideName || "Bride"} groomName={event.setup.groomName || "Groom"} guestName={guestName}/>
      : <h1 className="bg-emerald-900 p-5 text-center font-serif text-3xl text-white">{event.eventTitle}</h1>}
    <div className={styles.previewBody}>
      {choice && <section aria-label="Invitation card">{choice.key !== "overall" && <h2 className="mb-3 text-center font-serif text-2xl text-emerald-950">{choice.title}</h2>}{!photoAlreadyInGallery && <MediaPreview asset={choice.card} autoPlay/>}</section>}
      <PhotoInvitationDetails event={event}/>
      <InvitationPhotoGallery setup={event.setup}/>
      {children}
    </div>
  </article>;
}
