"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Heart, Sparkles } from "lucide-react";
import styles from "./WeddingEnvelope.module.css";
import type { EventMedia } from "@/lib/event-setup";
import { InvitationPlaybackContext } from "./InvitationPlaybackContext";

export function WeddingEnvelope({ brideName, groomName, enabled = true, storageKey, onReveal, children }: {
  brideName: string; groomName: string; enabled?: boolean; storageKey?: string; onReveal?: () => void; children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const [opening, setOpening] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const reveal = useRef<HTMLDivElement>(null);
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  useEffect(() => {
    try { if (storageKey && sessionStorage.getItem(storageKey) === "opened") setOpened(true); } catch { /* Storage is optional. */ }
    return () => clearTimeout(timer.current);
  }, [storageKey]);
  useEffect(() => {
    if (reveal.current) reveal.current.inert = !opened;
    if (opened || !enabled) {
      onRevealRef.current?.();
      if (opened) {
        try { if (storageKey) sessionStorage.setItem(storageKey, "opened"); } catch { /* Storage is optional. */ }
        reveal.current?.focus({ preventScroll: true });
      }
    }
  }, [opened, enabled, storageKey]);
  function open(direct = false) {
    if (opening && !direct) return;
    clearTimeout(timer.current);
    if (direct || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setOpened(true); return; }
    setOpening(true);
    timer.current = setTimeout(() => setOpened(true), 900);
  }
  if (!enabled) return <InvitationPlaybackContext.Provider value>{children}</InvitationPlaybackContext.Provider>;
  const initials = `${brideName.trim().charAt(0)} & ${groomName.trim().charAt(0)}`;
  return <div className={`${styles.experience} ${!opened ? styles.sealed : ""} ${opening && !opened ? styles.opening : ""}`}>
    <div ref={reveal} tabIndex={-1} className={styles.revealed} aria-label="Your wedding invitation" aria-hidden={!opened}><InvitationPlaybackContext.Provider value={opened}>{children}</InvitationPlaybackContext.Provider></div>
    {!opened && <section className={styles.cover} aria-label="A wedding invitation">
      <div className={styles.coverBrand}><Heart size={14}/><span>MEMORICA</span></div>
      <div className={styles.sealCard}>
        <p className={styles.eyebrow}>AN INVITATION, SEALED WITH LOVE</p>
        <h1 className={styles.coverNames}>{brideName}<em>&</em>{groomName}</h1>
        <p className={styles.coverMessage}>Together with our families, we invite you to celebrate.</p>
        <button type="button" className={styles.sealButton} onClick={() => open()} disabled={opening} aria-label={`Open ${brideName} and ${groomName}’s wedding invitation`}>
          <span className={styles.seal}>{initials}</span>
        </button>
        <p role="status" className={styles.openHint}>{opening ? "Your invitation awaits…" : "Tap the seal to open"}</p>
        <button type="button" onClick={() => open(true)} className={styles.skip}>View invitation directly <ArrowRight size={14}/></button>
      </div>
      <p className={styles.coverFooter}>WITH LOVE, {brideName.toLocaleUpperCase()} & {groomName.toLocaleUpperCase()}</p>
    </section>}
  </div>;
}

export function RoyalInvitationHero({ brideName, groomName, dateLabel, guestName, photo, photoFit = "contain", photoPlaceholder = false, mediaBasePath = "/api/media" }: {
  brideName: string; groomName: string; dateLabel?: string; guestName?: string; photo?: EventMedia | null; photoFit?: "contain" | "cover"; photoPlaceholder?: boolean; mediaBasePath?: string;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => setPhotoFailed(false), [photo?.id]);
  return <header className={`${styles.hero} ${photo || photoPlaceholder ? styles.photoHero : ""}`}>
    <div className={styles.grain} aria-hidden="true"/>
    <div className={styles.heroArch} aria-hidden="true"/>
    <div className={`${styles.sprig} ${styles.sprigLeft}`} aria-hidden="true">{Array.from({length:7},(_,i)=><span key={i}/>)}</div>
    <div className={`${styles.sprig} ${styles.sprigRight}`} aria-hidden="true">{Array.from({length:7},(_,i)=><span key={i}/>)}</div>
    <div className={styles.heroContent}>
      {photo && !photoFailed && <figure className={`${styles.couplePortrait} ${photoFit === "contain" ? styles.fullPhoto : ""}`}><img src={`${mediaBasePath}/${photo.id}`} alt={`${brideName} and ${groomName}`} style={{objectFit:photoFit}} onError={() => setPhotoFailed(true)}/></figure>}
      {!photo && photoPlaceholder && <figure className={styles.couplePortrait}><div className={styles.portraitPlaceholder}><span>{brideName.trim().charAt(0)} & {groomName.trim().charAt(0)}</span><small>Your cover photo</small></div></figure>}
      {photoFailed && <p className={styles.photoFallback}>Your invitation is below. The couple’s photo is temporarily unavailable.</p>}
      <div className={styles.monogram}>{brideName.trim().charAt(0)}<span>&</span>{groomName.trim().charAt(0)}</div>
      <p className={styles.eyebrow}>TOGETHER WITH OUR FAMILIES</p>
      {guestName && <p className={styles.forGuest}>A little love note for {guestName}</p>}
      <h1 className={styles.names}><span>{brideName}</span><em>&</em><span>{groomName}</span></h1>
      <div className={styles.goldRule} aria-hidden="true"><span/><Sparkles size={15}/><span/></div>
      <p className={styles.heroMessage}>With full hearts, we invite you<br/>to celebrate our forever.</p>
      {dateLabel && <p className={styles.heroDate}>{dateLabel}</p>}

    </div>
  </header>;
}

export function InvitationUpdatesPrompt({ signedIn = false, canViewUpdates = false, updatesUrl, onSignIn }: {
  signedIn?: boolean; canViewUpdates?: boolean; updatesUrl?: string; onSignIn: () => void;
}) {
  return <section className={styles.updates} aria-label="More details and wedding updates">
    <span className={styles.updatesIcon}><Heart size={20}/></span>
    <p className={styles.eyebrow}>THE CELEBRATION CONTINUES</p>
    <h2>Stay close to the celebration.</h2>
    <p>{signedIn ? canViewUpdates ? "Wedding announcements, photos and guest moments, together in one place." : "Submit your RSVP to join the celebration, or open your personal invitation link." : "Sign in to submit your RSVP and see wedding announcements, photos and updates."}</p>
    {signedIn && canViewUpdates && updatesUrl
      ? <a className={styles.signIn} href={updatesUrl}>View wedding updates <ArrowRight size={16}/></a>
      : !signedIn && <button type="button" className={styles.signIn} onClick={onSignIn}>Sign in for RSVP & updates <ArrowRight size={16}/></button>}
    <small>The invitation is always yours to view. No sign-in needed.</small>
  </section>;
}
