"use client";

import type { ReactNode } from "react";
import { MediaPreview } from "@/components/EventSetupForm";
import { invitationOptions } from "@/lib/event-setup";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";
import { RoyalInvitationHero } from "./WeddingEnvelope";
import { InvitationPhotoGallery, PhotoInvitationDetails } from "./PhotoInvitationDetails";
import InvitationMusicPlayer from "./InvitationMusicPlayer";
import { InvitationMusicProvider } from "./InvitationMusicContext";
import styles from "./WeddingEnvelope.module.css";

export default function InvitationContents({ event, guestName, children, topContent }: { event: InvitationPreviewModel; guestName?: string; children?: ReactNode; topContent?: ReactNode }) {
  const choice = invitationOptions(event).find(item => item.key === (event.selectedInvitationKey || "overall"));
  const target = event.selectedInvitationTarget || (event.selectedInvitationKey === "overall" ? "overall" : choice ? event.selectedInvitationKey : "overall");
  const card = event.previewCard || choice?.card || null;
  const title = event.previewTitle || choice?.title || "";
  const photoAlreadyInGallery = event.setup.invitationDesign === "photo-envelope" && Boolean(card && event.setup.photos.some(photo => photo.id === card.id));
  const showTitle = Boolean(title && (target !== "overall" || title !== event.eventTitle));
  const cardIsVideo = Boolean(card && card.mime.startsWith("video/"));
  return <InvitationMusicProvider music={event.setup.music}>
    <article className={styles.preview}>
      {!cardIsVideo && <InvitationMusicPlayer/>}
      {topContent}
      {(!event.eventType || event.eventType === "Wedding")
        ? <RoyalInvitationHero brideName={event.setup.brideName || "Bride"} groomName={event.setup.groomName || "Groom"} guestName={guestName}/>
        : <h1 className="bg-emerald-900 p-5 text-center font-serif text-3xl text-white">{event.eventTitle}</h1>}
      <div className={styles.previewBody}>
        {card && <section aria-label="Invitation card">{showTitle && <h2 className="mb-3 text-center font-serif text-2xl text-emerald-950">{title}</h2>}{!photoAlreadyInGallery && <MediaPreview asset={card} autoPlay/>}</section>}
        <PhotoInvitationDetails event={event}/>
        <InvitationPhotoGallery setup={event.setup}/>
        {children}
      </div>
    </article>
  </InvitationMusicProvider>;
}
