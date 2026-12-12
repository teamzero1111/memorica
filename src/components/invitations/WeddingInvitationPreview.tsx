"use client";
import { EMPTY_SETUP, type EventMedia } from "@/lib/event-setup";
import { InvitationPhotoGallery, PhotoInvitationDetails } from "./PhotoInvitationDetails";
import { useAuth } from "@/components/AuthProvider";
import { WeddingEnvelope, RoyalInvitationHero, InvitationUpdatesPrompt } from "./WeddingEnvelope";
import styles from "./WeddingEnvelope.module.css";

export default function WeddingInvitationPreview({ photos = [] }: { photos?: EventMedia[] }) {
  const { user, openAuthModal } = useAuth();
  const setup = {...EMPTY_SETUP,groomName:"Anukant",brideName:"Payal",photos};
  return <WeddingEnvelope brideName="Payal" groomName="Anukant">
    <article className={styles.preview}>
      <p className={styles.previewLabel}>DESIGN PREVIEW · PAYAL & ANUKANT</p>
      <RoyalInvitationHero brideName="Payal" groomName="Anukant" photo={photos[0]} photoPlaceholder={!photos.length} mediaBasePath="/local-preview"/>
      <div className={styles.previewBody}>
        <PhotoInvitationDetails event={{eventTitle:"Payal & Anukant",date:"",venue:"",setup}}/>
        <InvitationPhotoGallery setup={setup} coverId={photos[0]?.id} mediaBasePath="/local-preview"/>
        <p className={styles.previewClosing}>We can’t wait to celebrate with you.<br/>With love, Payal & Anukant</p>
        <InvitationUpdatesPrompt signedIn={Boolean(user)} onSignIn={() => openAuthModal({title:"Stay close to the celebration",subtitle:"Sign in with Google for more details and wedding updates. You can view the invitation without signing in."})}/>
      </div>
      <p className={styles.previewCredit}>WITH LOVE · MEMORICA</p>
    </article>
  </WeddingEnvelope>;
}
