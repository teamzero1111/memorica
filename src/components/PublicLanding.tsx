"use client";

import { ArrowDown, ArrowRight, CalendarDays, Check, Heart, Lock, Mail, MapPin, MessageCircle, Pin } from "lucide-react";
import { useAuth } from "./AuthProvider";
import styles from "./PublicLanding.module.css";

const experiences = [
  {
    title: "Invitations",
    showInvite: true,
    icon: Mail,
    heading: "Make an invite worth opening.",
    copy: "Create a photo invitation or upload an image, PDF or short video. Preview it as your guests will see it, then share the link on WhatsApp or anywhere you message them. RSVPs come back to one guest list.",
  },
  {
    title: "Private feed",
    showInvite: false,
    icon: Lock,
    heading: "A social feed just for your guests.",
    copy: "You approve who joins. Inside, guests can see pinned announcements, share photos, and leave comments and wishes with people who were invited.",
  },
];

function ProductPreview({ showInvite }: { showInvite: boolean }) {
  return (
    <div className={styles.preview}>
      <div className={styles.previewTop}>
        <span>Sample event</span>
        <span>{showInvite ? "Invitation" : <><Lock size={12} /> Private feed</>}</span>
      </div>
      {showInvite ? (
        <div className={styles.invite}>
          <Mail size={22} aria-hidden="true" />
          <span>You’re invited</span>
          <strong>A Saturday Together</strong>
          <span><MapPin size={14} /> The Garden Courtyard</span>
        </div>
      ) : (
        <>
          <div className={styles.pinned}>
            <span><Pin size={13} /> Pinned by the host</span>
            <strong>See you in the courtyard!</strong>
            <small><CalendarDays size={14} /> Saturday, 4 pm</small>
          </div>
          <div className={styles.feed}>
            <p><strong>Riya</strong> Can’t wait to see everyone!</p>
            <div><span><Heart size={15} /> 8</span><span><MessageCircle size={15} /> 2</span></div>
          </div>
        </>
      )}
    </div>
  );
}

export default function PublicLanding() {
  const { openAuthModal } = useAuth();
  const createEvent = () => openAuthModal({
    title: "Create an event",
    subtitle: "Continue with Google to set up your event and share your first invitation.",
  });
  return (
    <div className={styles.landing}>
      <section className={styles.hero}>
        <div className={styles.wrap + " " + styles.heroGrid}>
          <div className={styles.heroCopy}>
            <h1>Your event’s <em>social media</em></h1>
            <p>Create an invite and share it with a link. Give approved guests a space for updates, photos, and conversations.</p>
            <div className={styles.actions}>
              <button className={styles.primary} type="button" onClick={createEvent}>Create an event <ArrowRight size={18} /></button>
              <a className={styles.secondary} href="#explore">Explore Memorica <ArrowDown size={17} /></a>
            </div>
            <button type="button" className={styles.signIn} onClick={() => openAuthModal({ title: "View your invitations", subtitle: "Continue with Google to see your invitations and RSVPs." })}>Already invited? Sign in</button>
          </div>
          <div className={styles.heroVisual}>
            <img className={styles.scene} src="/illustrations/event-gathering.jpg" alt="Friends and family catching up around a table in a leafy courtyard" width={1000} height={780} fetchPriority="high" />
            <div className={styles.heroPreview}><ProductPreview showInvite={false} /></div>
          </div>
        </div>
      </section>

      <section id="explore" className={styles.wrap + " " + styles.explore}>
        <div className={styles.exploreHeader}>
          <h2>From the first invite to the last photo.</h2>
        </div>
        <div className={styles.featureGrid}>
          {experiences.map(({ title, icon: Icon, heading, copy, showInvite }) => (
            <article key={title} className={styles.feature}>
              <div>
                <p className={styles.featureLabel}><Icon size={17} aria-hidden="true" /> {title}</p>
                <h3>{heading}</h3>
                <p className={styles.featureCopy}>{copy}</p>
              </div>
              <ProductPreview showInvite={showInvite} />
            </article>
          ))}
        </div>
      </section>

      <section className={styles.wrap + " " + styles.steps} aria-label="How it works">
        <article><Mail aria-hidden="true" /><h3>Share the invite</h3><p>Guests can open your invitation and see the schedule straight from the link.</p></article>
        <article><Check aria-hidden="true" /><h3>Collect the RSVPs</h3><p>Guests sign in to reply. Their responses appear in your guest list.</p></article>
        <article><Lock aria-hidden="true" /><h3>Welcome your guests</h3><p>Approve guests who RSVP Yes to give them access to your private event feed.</p></article>
      </section>

      <section className={styles.closing}>
        <h2>Bring your people together.</h2>
        <button className={styles.primary} type="button" onClick={createEvent}>Create an event <ArrowRight size={18} /></button>
        <p className={styles.availability}>Wedding setup is available today.</p>
      </section>
    </div>
  );
}
