"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { rsvpReturnPath } from "@/lib/guest-rsvp-navigation";
import { guestAccessLabel } from "@/lib/guest-access";

export default function GuestSignInBanner({ inviteToken, canViewUpdates, preview = false, canManage = false, slug, rsvpStatus, accessStatus }: { inviteToken?: string; canViewUpdates: boolean; preview?: boolean; canManage?: boolean; slug?: string; rsvpStatus?: string; accessStatus?: string }) {
  const { user, openAuthModal } = useAuth();
  const [notice, setNotice] = useState("");
  const signedIn = !preview && Boolean(user);
  const answered = Boolean(rsvpStatus && rsvpStatus !== "pending");
  function join() {
    if (preview) { setNotice("Preview only. Guests continue with Google, then confirm their RSVP."); return; }
    openAuthModal({ title: "Join the celebration", subtitle: "Sign in with Google, then confirm your RSVP. RSVP Yes and host approval open your Wedding Circle.", claimInviteToken: inviteToken, returnTo: rsvpReturnPath(window.location.href), dismissLabel: "Keep viewing" });
  }
  return <section aria-label="Join for wedding updates" className="border-b border-emerald-100 bg-emerald-50 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-emerald-950">Stay updated on the celebration</p><p className="mt-0.5 text-xs text-stone-600">{signedIn && canViewUpdates ? "Your Wedding Circle is ready." : signedIn && answered ? guestAccessLabel(accessStatus, rsvpStatus) : "RSVP Yes to request access to the Wedding Circle."}</p></div>
      {signedIn ? <Link href={canManage && slug ? `/events/${slug}/social` : canViewUpdates ? "/?view=invited" : "#rsvp"} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">{canManage ? "Open Wedding Circle" : canViewUpdates ? "My invited events" : answered ? "View RSVP" : "Confirm RSVP"}</Link> : <button type="button" onClick={join} className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">Join for updates</button>}
    </div>{notice && <p role="status" className="mt-2 text-xs text-emerald-800">{notice}</p>}
  </section>;
}
