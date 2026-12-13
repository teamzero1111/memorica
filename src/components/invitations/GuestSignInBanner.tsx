"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { rsvpReturnPath } from "@/lib/guest-rsvp-navigation";

export default function GuestSignInBanner({ inviteToken, canViewUpdates, preview = false, canManage = false, slug }: { inviteToken?: string; canViewUpdates: boolean; preview?: boolean; canManage?: boolean; slug?: string }) {
  const { user, openAuthModal } = useAuth();
  const [notice, setNotice] = useState("");
  const signedIn = !preview && Boolean(user);
  function join() {
    if (preview) { setNotice("Preview only. Guests continue with Google, then confirm their RSVP."); return; }
    openAuthModal({ title: "Join the celebration", subtitle: "Sign in with Google, then confirm your RSVP. A Yes response unlocks the wedding feed and updates.", claimInviteToken: inviteToken, returnTo: rsvpReturnPath(window.location.href), dismissLabel: "Keep viewing" });
  }
  return <section aria-label="Join for wedding updates" className="border-b border-emerald-100 bg-emerald-50 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-emerald-950">Stay updated on the celebration</p><p className="mt-0.5 text-xs text-stone-600">{signedIn && canViewUpdates ? "Your wedding feed is ready." : "Confirm Yes to join the wedding feed and updates."}</p></div>
      {signedIn ? <Link href={canManage && slug ? `/events/${slug}/social` : canViewUpdates ? "/?view=invited" : "#rsvp"} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">{canManage ? "View wedding feed" : canViewUpdates ? "My invited events" : "Confirm RSVP"}</Link> : <button type="button" onClick={join} className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">Join for updates</button>}
    </div>{notice && <p role="status" className="mt-2 text-xs text-emerald-800">{notice}</p>}
  </section>;
}
