import { CalendarDays, MapPin } from "lucide-react";
import { formatSubEventTime, type EventSetup } from "@/lib/event-setup";
import { formatWeddingDate } from "@/lib/types";
import styles from "./WeddingEnvelope.module.css";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";

export type PhotoInvitationModel = InvitationPreviewModel;
export function PhotoInvitationDetails({ event }: { event: PhotoInvitationModel }) {
  const ceremonies = event.setup.subEvents.filter(sub => !event.selectedInvitationKey || event.selectedInvitationKey === "overall" || event.selectedInvitationKey === sub.id);
  const families = [[event.setup.partnerOneMother,event.setup.partnerOneFather],[event.setup.partnerTwoMother,event.setup.partnerTwoFather]].map(names => names.filter(Boolean).join(" & ")).filter(Boolean);
  return <>
    <p className={styles.previewIntro}>{!event.eventType || event.eventType === "Wedding" ? <>Two hearts, one beautiful beginning.<br/>Your presence would make it complete.</> : "We invite you to join our celebration."}</p>
    <section className={styles.detail}><CalendarDays size={22}/><div><small>The day we say forever</small><h2>{event.date ? formatWeddingDate(event.date) : "Date to be announced"}</h2>{event.endDate && event.endDate.slice(0,10) !== event.date.slice(0,10) && <p>Celebrations until {formatWeddingDate(event.endDate)}</p>}</div></section>
    <section className={styles.detail}><MapPin size={22}/><div><small>A place for our beginning</small><h2>{event.venue || "Venue to be announced"}</h2>{event.venue && <a className={styles.directions} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}`} target="_blank" rel="noreferrer">Get directions ↗</a>}</div></section>
    {families.length > 0 && <p className={styles.familyBlessings}>With the blessings of<br/>{families.join(" and ")}</p>}
    {ceremonies.length > 0 && <section className={styles.ceremonyList} aria-label="Wedding celebrations"><p className={styles.eyebrow}>OUR CELEBRATIONS</p>{ceremonies.map(sub => <div key={sub.id}><h3>{sub.name}</h3><p>{formatSubEventTime(sub.from)}{sub.to && ` — ${formatSubEventTime(sub.to)}`}</p>{sub.remarks && <p>{sub.remarks}</p>}</div>)}</section>}
    {(event.setup.coupleHashtag || event.setup.otherHashtags) && <p className={styles.familyBlessings}>{event.setup.coupleHashtag} {event.setup.otherHashtags}</p>}
  </>;
}

export function InvitationPhotoGallery({ setup, coverId, mediaBasePath = "/api/media" }: { setup: EventSetup; coverId?: string; mediaBasePath?: string }) {
  const photos = setup.photos.filter(photo => photo.id !== coverId);
  if (!photos.length) return null;
  return <section className={styles.photoGallery} aria-label="Couple photographs"><p className={styles.eyebrow}>LITTLE MOMENTS, FOREVER MEMORIES</p><div>{photos.map(photo => <figure key={photo.id}><img src={`${mediaBasePath}/${photo.id}`} alt="A moment shared by the couple" loading="lazy" style={{objectFit:setup.photoFit || "contain"}}/></figure>)}</div>{photos.length > 1 && <p>Swipe to see more photos</p>}</section>;
}
