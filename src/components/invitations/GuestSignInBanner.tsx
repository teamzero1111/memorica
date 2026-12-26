"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { rsvpReturnPath } from "@/lib/guest-rsvp-navigation";

export default function GuestSignInBanner({ inviteToken, canViewUpdates, preview = false, canManage = false, slug, rsvpStatus }: { inviteToken?: string; canViewUpdates: boolean; preview?: boolean; canManage?: boolean; slug?: string; rsvpStatus?: string }) {
  const { user, openAuthModal } = useAuth();
  const [notice, setNotice] = useState("");
  const signedIn = !preview && Boolean(user);
  const answered = Boolean(rsvpStatus && rsvpStatus !== "pending");
  function join() {
    if (preview) { setNotice("Preview only. Guests continue with Google, then confirm their RSVP."); return; }
    openAuthModal({ title: "Join the celebration", subtitle: "Sign in with Google, then confirm your RSVP.", claimInviteToken: inviteToken, returnTo: rsvpReturnPath(window.location.href), dismissLabel: "Keep viewing" });
  }
  return <section aria-label="Join for wedding updates" className="border-b border-emerald-100 bg-emerald-50 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold text-emerald-950">Stay updated on the celebration</p><p className="mt-0.5 text-xs text-stone-600">{signedIn && canViewUpdates ? "Your Wedding Circle is ready." : signedIn ? answered ? "Your RSVP is saved." : "Send your RSVP when you’re ready." : "Sign in to send your RSVP."}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        {signedIn ? (
          canViewUpdates && slug ? (
            <Link href={`/events/${slug}/social`} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">Enter event</Link>
          ) : (
            <Link href="#rsvp" className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">{answered ? "View RSVP" : "Confirm RSVP"}</Link>
          )
        ) : (
          <button type="button" onClick={join} className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">Join for updates</button>
        )}
        {slug && <Link href="#rsvp" className="inline-flex min-h-11 items-center rounded-xl border border-emerald-800 px-4 text-sm font-semibold text-emerald-900">Update RSVP</Link>}
      </div>
    </div>{notice && <p role="status" className="mt-2 text-xs text-emerald-800">{notice}</p>}
  </section>;
}
