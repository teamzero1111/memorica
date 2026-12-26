"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { validPhone, normalizeWhatsAppPhone } from "@/lib/contact-validation";
import { readRsvpDraft, writeRsvpDraft } from "@/lib/rsvp-draft";
import { rsvpReturnPath } from "@/lib/guest-rsvp-navigation";
import { guestRsvpLabel, type GuestAccessStatus } from "@/lib/guest-access";
import type { RsvpStatus } from "@/lib/types";

type Response = Exclude<RsvpStatus, "pending">;
export interface RsvpGuest {
  id: string; name: string; inviteToken: string; rsvpStatus: RsvpStatus;
  accessStatus?: GuestAccessStatus; whatsappConsentNumber?: string | null; claimedByOther?: boolean;
}

export default function GuestRsvp({ slug, invitationKey, inviteToken, guest, savedConsentNumber, savedRsvpStatus, canViewUpdates, canManage = false, onSaved, preview = false, confirmAfterSignIn = false, inPrompt = false }: {
  slug: string; invitationKey: string; inviteToken?: string; guest: RsvpGuest | null;
  canViewUpdates: boolean; canManage?: boolean; onSaved: (response?: Response) => Promise<void>;
  savedConsentNumber?: string | null; savedRsvpStatus?: RsvpStatus;
  preview?: boolean; confirmAfterSignIn?: boolean;
  inPrompt?: boolean;
}) {
  const auth = useAuth();
  const user = preview ? null : auth.user;
  const authLoading = preview ? false : auth.loading;
  const draftKey = `memorica:rsvp:v2:${slug}:${invitationKey}`;
  const priorRsvp = guest?.rsvpStatus ?? savedRsvpStatus;
  const priorResponse = priorRsvp && priorRsvp !== "pending" ? priorRsvp : null;
  // Ordinary visits always start with a deliberate choice. Restore a choice
  // only when returning from the sign-in the guest just requested.
  const [draft] = useState(() => !preview && user && confirmAfterSignIn ? readRsvpDraft(draftKey) : null);
  const [response, setResponse] = useState<Response | null>(draft?.response || null);
  const [confirming, setConfirming] = useState(inPrompt);
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const pendingChoice = useRef<Response | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(() => Boolean(priorResponse && !confirmAfterSignIn && !inPrompt));
  const [withdrewYesRsvp, setWithdrewYesRsvp] = useState(false);
  const [accessStatus,setAccessStatus] = useState<GuestAccessStatus>(guest?.accessStatus || "pending");
  const [whatsappChoice, setWhatsappChoice] = useState<{ userId: string; phone: string; checked: boolean } | null>(null);
  const whatsappNumber = normalizeWhatsAppPhone(user?.whatsappPhone);
  const currentChoice = whatsappChoice?.userId === user?.id && whatsappChoice?.phone === whatsappNumber ? whatsappChoice : null;
  const consentNumber = savedConsentNumber ?? guest?.whatsappConsentNumber;
  const firstRsvp = !priorRsvp || priorRsvp === "pending";
  const whatsappOptIn = Boolean(whatsappNumber && (currentChoice?.checked ??
    (firstRsvp || consentNumber === whatsappNumber)));
  const section = useRef<HTMLElement>(null);
  const guestToken = inviteToken || guest?.inviteToken;
  const profileComplete = Boolean(user?.name.trim() && validPhone(user.whatsappPhone || ""));

  useEffect(() => {
    setSaved(Boolean(priorResponse && !confirmAfterSignIn && !inPrompt));
    if (user && pendingChoice.current) {
      setResponse(pendingChoice.current);
      pendingChoice.current = null;
      setConfirming(true);
    } else if (user && (inPrompt || confirmAfterSignIn || draft?.response)) setConfirming(true);
    else { setConfirming(false); setResponse(null); }
  }, [user?.id, confirmAfterSignIn, draft?.response, inPrompt, priorResponse]);
  useEffect(() => {
    if (confirming && profileComplete && !authLoading) {
      if (!inPrompt) section.current?.scrollIntoView({ block: "start" });
      section.current?.focus({ preventScroll: true });
    }
  }, [confirming, profileComplete, authLoading, inPrompt]);

  function signIn(nextResponse: Response | null = response) {
    if (preview) { setNotice("Preview only. Google sign-in opens first; guests then confirm their RSVP. No response was saved."); return; }
    writeRsvpDraft(draftKey, { response: nextResponse, savedAt: Date.now() });
    auth.openAuthModal({
      title: "Sign in to confirm your RSVP",
      subtitle: "Continue with Google. You’ll review your response before it is saved.",
      claimInviteToken: guestToken, dismissLabel: "Keep viewing",
      returnTo: rsvpReturnPath(window.location.href, { slug, invitationKey }),
    });
  }
  async function choose(value: Response) {
    setResponse(value); setError(""); setSaved(false);
    if (user) {
      setConfirming(true);
      return;
    }
    if (preview) {
      signIn(value);
      return;
    }
    setCheckingSession(true);
    pendingChoice.current = value;
    try {
      const account = await auth.refreshAuth(true, true);
      if (account === null) signIn(value);
      else if (account === undefined) setError("We couldn’t check your sign-in. Please try your RSVP choice again.");
    } finally {
      setCheckingSession(false);
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!user) { signIn(); return; }
    if (!response || busy) return;
    setBusy(true);
    setWithdrewYesRsvp(priorRsvp === "yes" && response !== "yes");
    try {
      const res = await fetch(`/api/invite/${slug}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(response === "yes" && whatsappNumber ? { whatsappOptIn, whatsappOptInPhone: whatsappNumber } : {}),
          rsvpStatus: response, inviteToken: guestToken, invitationKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "profile_required") auth.editContactDetails();
        if (data.code === "sign_in_required") signIn();
        throw new Error(data.error || "Could not save your RSVP. Try again.");
      }
      try { sessionStorage.removeItem(draftKey); } catch { /* Storage is optional. */ }
      setAccessStatus(data.guest?.accessStatus || "pending");
      setSaved(true); setConfirming(false);
      await auth.refreshAuth(); await onSaved(response);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save your RSVP."); }
    finally { setBusy(false); }
  }
  const savedResponse = response || priorResponse;
  const feedAllowed = canManage || (saved
    ? savedResponse === "yes" && (accessStatus === "approved" || guest?.accessStatus === "approved")
    : canViewUpdates);
  return <section ref={section} id={inPrompt ? `rsvp-prompt-${slug}` : "rsvp"} tabIndex={-1} aria-labelledby={inPrompt ? `rsvp-prompt-heading-${slug}` : "rsvp-heading"} className="mt-5 scroll-mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-5">
    <h2 id={inPrompt ? `rsvp-prompt-heading-${slug}` : "rsvp-heading"} className="font-serif text-2xl text-emerald-950">{saved ? "Your RSVP is saved" : confirming && user ? "Submit your RSVP" : "Will you celebrate with us?"}</h2>
    {guest?.claimedByOther ? <div className="mt-3 space-y-3 text-sm text-stone-600"><p>This invitation is linked to a Google account. Use the same account to submit or edit its RSVP.</p><button type="button" onClick={() => user ? void auth.signOut() : signIn()} className="min-h-11 font-semibold text-emerald-800 underline">{user ? "Sign out & use the invited account" : "Sign in with the invited account"}</button></div>
    : saved && !confirming ? <div className="mt-3 space-y-3">
      <p role="status" className="flex items-center gap-2 text-sm text-emerald-900"><CheckCircle2 size={18}/>Response: {guestRsvpLabel(savedResponse)}</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Saved RSVP response">
        {(["yes", "no", "maybe"] as const).map(value => <button type="button" key={value} aria-pressed={savedResponse === value} disabled className={`min-h-12 rounded-xl border px-3 text-base font-semibold ${savedResponse === value ? "border-stone-400 bg-stone-200 text-stone-700" : "border-stone-200 bg-stone-100 text-stone-400"}`}>{value === "yes" ? "Yes" : value === "no" ? "No" : "Maybe"}</button>)}
      </div>
      {withdrewYesRsvp && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">Your RSVP changed from Yes. You will no longer receive event updates or access the event feed.</p>}
      <div className="flex flex-wrap gap-3">{feedAllowed && <Link href={`/events/${slug}/social`} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">Enter event</Link>}<button type="button" onClick={() => {setSaved(false); setConfirming(true); setResponse(null);}} className="min-h-11 px-2 text-sm font-semibold text-emerald-800 underline">Change RSVP</button></div>
    </div>
    : <form onSubmit={submit} className="mt-4 space-y-4">
      <p className="text-sm text-stone-600">Choose Yes, No or Maybe to continue.</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Your RSVP response">{(["yes", "no", "maybe"] as const).map(value => <button type="button" key={value} aria-pressed={response === value} onClick={() => void choose(value)} disabled={checkingSession || authLoading} className={`min-h-12 rounded-xl border px-3 text-base font-semibold ${response === value ? "border-emerald-800 bg-emerald-800 text-white" : "border-stone-300 bg-white text-stone-700"}`}>{value === "yes" ? "Yes" : value === "no" ? "No" : "Maybe"}</button>)}</div>
      {priorRsvp === "yes" && response && response !== "yes" && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">Changing your RSVP to {guestRsvpLabel(response)} means you will no longer receive event updates or access the event feed.</p>}
      {user && confirming && <>
        <div className="flex items-center justify-between gap-2 text-xs text-stone-500"><span className="min-w-0 break-words">Replying as {user.name}</span><button type="button" onClick={auth.editContactDetails} className="min-h-11 shrink-0 text-emerald-800 underline">Edit contact details</button></div>
        {response === "yes" && (
          <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-emerald-200 bg-white p-3 text-sm font-semibold text-emerald-950">
            <input
              type="checkbox"
              checked={whatsappOptIn}
              disabled={!whatsappNumber || busy}
              onChange={event => {
                if (whatsappNumber) setWhatsappChoice({ userId: user.id, phone: whatsappNumber, checked: event.target.checked });
              }}
              className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
            />
            <span>
              Send me WhatsApp updates for this event
              <span className="mt-1 block text-xs font-normal text-stone-600">
                {whatsappNumber
                  ? `Optional. Memorica will send event updates to ${whatsappNumber}.`
                  : "Add your WhatsApp number in contact details to opt in."}
              </span>
            </span>
          </label>
        )}
        <button disabled={!response || busy || authLoading} className="min-h-12 w-full rounded-xl bg-emerald-800 px-4 font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : response === "yes" && whatsappOptIn ? "Confirm RSVP & get WhatsApp updates" : "Confirm RSVP"}</button>
      </>}
      {!user && <p role="status" className="text-xs text-stone-500">{checkingSession || authLoading ? "Checking your sign-in…" : "Choose a response to continue. If needed, you’ll be asked to sign in."}</p>}
      {user && !confirming && guest?.rsvpStatus && guest.rsvpStatus !== "pending" && <p className="text-xs text-stone-500">Your RSVP is saved: {guestRsvpLabel(guest.rsvpStatus)}. Select an option to change it.</p>}
      {feedAllowed && !inPrompt && <Link href={`/events/${slug}/social`} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline">{canManage ? "View wedding feed" : "Enter event"}</Link>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    </form>}
  </section>;
}
