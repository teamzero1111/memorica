"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, MapPin } from "lucide-react";
import { formatSubEventTime, type EventSetup } from "@/lib/event-setup";
import { formatWeddingDate } from "@/lib/types";
import styles from "./WeddingEnvelope.module.css";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";

export type PhotoInvitationModel = InvitationPreviewModel;
export function PhotoInvitationDetails({ event }: { event: PhotoInvitationModel }) {
  const selectedTarget =
    event.selectedInvitationTarget ||
    (!event.selectedInvitationKey || event.selectedInvitationKey === "overall"
      ? "overall"
      : event.setup.subEvents.some(sub => sub.id === event.selectedInvitationKey)
      ? event.selectedInvitationKey
      : "overall");
  const ceremonies = event.setup.subEvents.filter(sub => selectedTarget === "overall" || selectedTarget === sub.id);
  const families = [[event.setup.partnerOneMother,event.setup.partnerOneFather],[event.setup.partnerTwoMother,event.setup.partnerTwoFather]].map(names => names.filter(Boolean).join(" & ")).filter(Boolean);
  return <>
    <div className={styles.detailGrid}>
      <section className={styles.detail}><CalendarDays size={18}/><div><small>When</small><h2>{event.date ? formatWeddingDate(event.date) : "Date to be announced"}</h2>{event.endDate && event.endDate.slice(0,10) !== event.date.slice(0,10) && <p>Until {formatWeddingDate(event.endDate)}</p>}</div></section>
      <section className={styles.detail}><MapPin size={18}/><div><small>Where</small><h2>{event.venue || "Venue to be announced"}</h2>{event.venue && <a className={styles.directions} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}`} target="_blank" rel="noreferrer">Get directions ↗</a>}</div></section>
    </div>
    {ceremonies.length > 0 && <details className={styles.ceremonyList}><summary>Wedding celebrations · {ceremonies.length} {ceremonies.length === 1 ? "ceremony" : "ceremonies"}</summary>{ceremonies.map(sub => <div key={sub.id}><h3>{sub.name}</h3><p>{formatSubEventTime(sub.from)}{sub.to && ` — ${formatSubEventTime(sub.to)}`}</p>{sub.remarks && <p>{sub.remarks}</p>}</div>)}</details>}
    {families.length > 0 && <p className={styles.familyBlessings}>With the blessings of {families.join(" and ")}</p>}
    {(event.setup.coupleHashtag || event.setup.otherHashtags) && <p className={styles.familyBlessings}>{event.setup.coupleHashtag} {event.setup.otherHashtags}</p>}
  </>;
}

export function InvitationPhotoGallery({ setup, mediaBasePath = "/api/media" }: { setup: EventSetup; coverId?: string; mediaBasePath?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const photos = setup.photos.filter((photo, i, all) => all.findIndex(item => item.id === photo.id) === i);
  if (!photos.length) return null;
  const current = Math.min(index, photos.length - 1);
  function move(next: number) {
    const item = track.current?.children[next] as HTMLElement | undefined;
    const first = track.current?.children[0] as HTMLElement | undefined;
    if (item && first) track.current?.scrollTo({ left: item.offsetLeft - first.offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  return <section className={styles.photoGallery} aria-label="Couple Photos" aria-roledescription="carousel">
    <div className={styles.galleryHeader}><h2>Couple Photos</h2>{photos.length > 1 && <div className={styles.galleryControls}>
      <button type="button" aria-label="Previous couple photo" disabled={current === 0} onClick={() => move(current - 1)}><ArrowLeft size={17} className="mx-auto"/></button>
      <span aria-live="polite" aria-atomic="true">{current + 1} / {photos.length}</span>
      <button type="button" aria-label="Next couple photo" disabled={current === photos.length - 1} onClick={() => move(current + 1)}><ArrowRight size={17} className="mx-auto"/></button>
    </div>}</div>
    <div ref={track} className={styles.galleryTrack} tabIndex={photos.length > 1 ? 0 : undefined} aria-label="Swipe to browse couple photos" onScroll={() => {
      const el = track.current;
      if (el) setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(el.scrollLeft / (el.clientWidth + 10)))));
    }}>{photos.map((photo, i) => <figure key={photo.id} role="group" aria-label={`Photo ${i + 1} of ${photos.length}`}><img src={`${mediaBasePath}/${photo.id}`} alt={`Couple photo ${i + 1}`} loading="lazy" style={{objectFit:setup.photoFit || "contain"}}/></figure>)}</div>
  </section>;
}
