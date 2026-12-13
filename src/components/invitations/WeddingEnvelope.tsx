"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, Heart, MailOpen, Sparkles } from "lucide-react";
import styles from "./WeddingEnvelope.module.css";
import type { EventMedia } from "@/lib/event-setup";

export function WeddingEnvelope({ brideName, groomName, enabled = true, children }: {
  brideName: string; groomName: string; enabled?: boolean; children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const [opening, setOpening] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const reveal = useRef<HTMLDivElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (reveal.current) reveal.current.inert = !opened;
    if (opened) { window.scrollTo({ top: 0, behavior: "instant" }); reveal.current?.focus({ preventScroll: true }); }
  }, [opened]);
  function open() {
    if (opening) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setOpened(true); return; }
    setOpening(true);
    timer.current = setTimeout(() => setOpened(true), 1550);
  }
  if (!enabled) return <>{children}</>;
  const initials = `${brideName.trim().charAt(0)} & ${groomName.trim().charAt(0)}`;
  return <div className={`${styles.experience} ${!opened ? styles.sealed : ""} ${opening && !opened ? styles.opening : ""}`}>
    <div ref={reveal} tabIndex={-1} className={styles.revealed} aria-label="Your wedding invitation" aria-hidden={!opened}>{children}</div>
    {!opened && <section className={styles.cover} aria-label="A wedding invitation">
    <div className={styles.grain} aria-hidden="true"/>
    <div className={styles.coverBrand}><Heart size={12}/><span>MEMORICA</span></div>
    <div className={styles.coverIntro}>
      <span className={styles.eyebrow}>AN INVITATION, SEALED WITH LOVE</span>
      <h1>{brideName}<em>&</em>{groomName}</h1>
      <p>A beautiful beginning. Your presence, our joy.</p>
    </div>
    <button type="button" className={styles.envelope} onClick={open} disabled={opening} aria-label={`Open ${brideName} and ${groomName}’s wedding invitation`}>
      <span className={styles.envelopeBack}/>
      <span className={styles.letter}><span>TOGETHER WITH OUR FAMILIES</span><strong>{brideName}<i>&</i>{groomName}</strong><span>WE INVITE YOU TO OUR FOREVER</span></span>
      <span className={styles.envelopePocket}/><span className={styles.envelopeFlap}><span/></span>
      <span className={styles.seal}>{initials}</span>
    </button>
    <div className={styles.openHint}><MailOpen size={17}/><span>{opening ? "A beautiful beginning awaits…" : "Tap the seal to open your invitation"}</span></div>
    <button type="button" onClick={() => { clearTimeout(timer.current); setOpened(true); }} className={styles.skip}>View invitation directly <ArrowRight size={13}/></button>
    <p className={styles.coverFooter}>MADE WITH LOVE · OPEN TO EVERY INVITED HEART</p>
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
      <p className={styles.heroDate}>{dateLabel || "A beautiful beginning awaits"}</p>
      <span className={styles.scrollHint}><ArrowDown size={14}/> YOUR INVITATION BELOW</span>
    </div>
  </header>;
}

export function InvitationUpdatesPrompt({ signedIn = false, canViewUpdates = false, updatesUrl, onSignIn }: {
  signedIn?: boolean; canViewUpdates?: boolean; updatesUrl?: string; onSignIn: () => void;
}) {
  return <section className={styles.updates} aria-label="More details and wedding updates">
    <span className={styles.updatesIcon}><Heart size={20}/></span>
    <p className={styles.eyebrow}>THE CELEBRATION CONTINUES</p>
    <h2>Stay close to every little moment.</h2>
    <p>{signedIn && !canViewUpdates ? "You’re signed in. Use your personal invitation link or contact the hosts to open the private celebration feed." : "Announcements, guest moments and photos live in one celebration feed. Sign in to Memorica to open it."}</p>
    {signedIn && canViewUpdates && updatesUrl
      ? <a className={styles.signIn} href={updatesUrl}>Open the celebration feed <ArrowRight size={16}/></a>
      : !signedIn && <button type="button" className={styles.signIn} onClick={onSignIn}>Sign in for the celebration feed <ArrowRight size={16}/></button>}
    <small>The invitation is always yours to view. No sign-in needed.</small>
  </section>;
}
