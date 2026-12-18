"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { arrivalDateBounds } from "@/lib/arrival-date";
import DateInput from "@/components/DateInput";
import { useAuth } from "@/components/AuthProvider";
import { validPhone, normalizeWhatsAppPhone } from "@/lib/contact-validation";
import { readRsvpDraft, writeRsvpDraft } from "@/lib/rsvp-draft";
import { rsvpReturnPath } from "@/lib/guest-rsvp-navigation";
import { guestAccessLabel, type GuestAccessStatus } from "@/lib/guest-access";
import type { RsvpStatus } from "@/lib/types";

type Response = Exclude<RsvpStatus, "pending">;
export interface RsvpGuest {
  id: string; name: string; inviteToken: string; rsvpStatus: RsvpStatus;
  accessStatus?: GuestAccessStatus; whatsappConsentNumber?: string | null; plannedArrival?: string | null; sharePlannedDates: boolean; claimedByOther?: boolean;
}

export default function GuestRsvp({ slug, invitationKey, inviteToken, guest, savedConsentNumber, canViewUpdates, canManage = false, onSaved, eventDate, eventEndDate, preview = false, confirmAfterSignIn = false, inPrompt = false }: {
  slug: string; invitationKey: string; inviteToken?: string; guest: RsvpGuest | null; revealed?: boolean;
  canViewUpdates: boolean; canManage?: boolean; onSaved: (response?: Response) => Promise<void>;
  eventDate: string; eventEndDate?: string | null; savedConsentNumber?: string | null;
  preview?: boolean; confirmAfterSignIn?: boolean;
  inPrompt?: boolean;
}) {
  const auth = useAuth();
  const router = useRouter();
  const user = preview ? null : auth.user;
  const authLoading = preview ? false : auth.loading;
  // v2 deliberately ignores drafts from the earlier two-date journey.
  const draftKey = `memorica:rsvp:v2:${slug}:${invitationKey}`;
  // Ordinary visits always start with a deliberate choice. Restore a choice
  // only when returning from the sign-in the guest just requested.
  const [draft] = useState(() => !preview && user && confirmAfterSignIn ? readRsvpDraft(draftKey) : null);
  const [response, setResponse] = useState<Response | null>(draft?.response || null);
  const [arrival, setArrival] = useState(draft?.arrival ?? guest?.plannedArrival?.slice(0, 10) ?? "");
  const [datesLater, setDatesLater] = useState(draft?.datesLater ?? false);
  const [shareDates, setShareDates] = useState(draft?.shareDates ?? guest?.sharePlannedDates ?? false);
  const [confirming, setConfirming] = useState(inPrompt);
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const pendingChoice = useRef<Response | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const [accessStatus,setAccessStatus] = useState<GuestAccessStatus>(guest?.accessStatus || "pending");
  const [whatsappChoice, setWhatsappChoice] = useState<{ userId: string; phone: string; checked: boolean } | null>(null);
  const whatsappNumber = normalizeWhatsAppPhone(user?.whatsappPhone);
  const currentChoice = whatsappChoice?.userId === user?.id && whatsappChoice?.phone === whatsappNumber ? whatsappChoice : null;
  const whatsappOptIn = Boolean(whatsappNumber && (currentChoice?.checked ?? ((savedConsentNumber ?? guest?.whatsappConsentNumber) === whatsappNumber)));
  const section = useRef<HTMLElement>(null);
  const guestToken = inviteToken || guest?.inviteToken;
  const arrivalBounds = arrivalDateBounds(eventDate, eventEndDate);
  const arrivalOutsideWindow = Boolean(arrival && arrivalBounds && (arrival < arrivalBounds.min || arrival > arrivalBounds.max));
  const profileComplete = Boolean(user?.name.trim() && validPhone(user.whatsappPhone || ""));

  useEffect(() => {
    setSaved(false);
    if (user && pendingChoice.current) {
      setResponse(pendingChoice.current);
      pendingChoice.current = null;
      setConfirming(true);
    } else if (user && (inPrompt || confirmAfterSignIn || draft?.response)) setConfirming(true);
    else { setConfirming(false); setResponse(null); }
  }, [user?.id, confirmAfterSignIn, draft?.response, inPrompt]);
  useEffect(() => {
    if (confirming && profileComplete && !authLoading) {
      if (!inPrompt) section.current?.scrollIntoView({ block: "start" });
      section.current?.focus({ preventScroll: true });
    }
  }, [confirming, profileComplete, authLoading, inPrompt]);

  function signIn(nextResponse: Response | null = response) {
    if (preview) { setNotice("Preview only. Google sign-in opens first; guests then confirm their RSVP. Only Yes unlocks the feed. No response was saved."); return; }
    writeRsvpDraft(draftKey, { response: nextResponse, arrival, datesLater: nextResponse === "yes" && response !== "yes" ? false : datesLater, shareDates, savedAt: Date.now() });
    auth.openAuthModal({
      title: "Sign in to confirm your RSVP",
      subtitle: "Continue with Google. You’ll review your response before it is saved.",
      claimInviteToken: guestToken, dismissLabel: "Keep viewing",
      returnTo: rsvpReturnPath(window.location.href, { slug, invitationKey }),
    });
  }
  async function choose(value: Response) {
    if (value === "yes" && response !== "yes") setDatesLater(false);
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
    try {
      const res = await fetch(`/api/invite/${slug}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(response === "yes" && currentChoice ? { whatsappOptIn, whatsappOptInPhone: whatsappNumber } : {}),
          rsvpStatus: response, inviteToken: guestToken, invitationKey,
          plannedArrival: response === "yes" && !datesLater ? arrival : null,
          arrivalLater: response === "yes" && datesLater,
          sharePlannedDates: response === "yes" && !datesLater && shareDates }),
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
      if (response === "yes" && !canManage && !inPrompt) router.push("/?view=invited");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save your RSVP."); }
    finally { setBusy(false); }
  }
  const feedAllowed = canManage || (saved ? response === "yes" && accessStatus === "approved" : canViewUpdates);
  const dateRequired = confirming && response === "yes" && !datesLater;
  return <section ref={section} id={inPrompt ? `rsvp-prompt-${slug}` : "rsvp"} tabIndex={-1} aria-labelledby={inPrompt ? `rsvp-prompt-heading-${slug}` : "rsvp-heading"} className="mt-5 scroll-mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 sm:p-5">
    <h2 id={inPrompt ? `rsvp-prompt-heading-${slug}` : "rsvp-heading"} className="font-serif text-2xl text-emerald-950">{saved ? "Your RSVP is saved" : confirming && user ? "Submit your RSVP" : "Will you celebrate with us?"}</h2>
    {guest?.claimedByOther ? <div className="mt-3 space-y-3 text-sm text-stone-600"><p>This invitation is linked to a Google account. Use the same account to submit or edit its RSVP.</p><button type="button" onClick={() => user ? void auth.signOut() : signIn()} className="min-h-11 font-semibold text-emerald-800 underline">{user ? "Sign out & use the invited account" : "Sign in with the invited account"}</button></div>
    : saved ? <div className="mt-3 space-y-3">
      <p role="status" className="flex items-center gap-2 text-sm text-emerald-900"><CheckCircle2 size={18}/>Response: {response === "yes" ? "Yes, attending" : response === "no" ? "No, unable to attend" : "Maybe"}</p>
      {!feedAllowed && <p className="text-sm text-stone-600">{response === "yes" ? guestAccessLabel(accessStatus,response) + ". Your RSVP is saved; the host controls Wedding Circle access." : "Your invitation stays available. RSVP Yes to request Wedding Circle access."}</p>}
      <div className="flex flex-wrap gap-3">{feedAllowed && <Link href={canManage ? `/events/${slug}/social` : "/?view=invited"} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">{canManage ? "View wedding feed" : "My invited events"}</Link>}<button type="button" onClick={() => {setSaved(false); setConfirming(true);}} className="min-h-11 px-2 text-sm font-semibold text-emerald-800 underline">Change RSVP</button></div>
    </div>
    : <form onSubmit={submit} className="mt-4 space-y-4">
      <p className="text-sm text-stone-600">Choose Yes, No or Maybe to continue.</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Your RSVP response">{(["yes", "no", "maybe"] as const).map(value => <button type="button" key={value} aria-pressed={response === value} onClick={() => void choose(value)} disabled={checkingSession || authLoading} className={`min-h-12 rounded-xl border px-3 text-base font-semibold ${response === value ? "border-emerald-800 bg-emerald-800 text-white" : "border-stone-300 bg-white text-stone-700"}`}>{value === "yes" ? "Yes" : value === "no" ? "No" : "Maybe"}</button>)}</div>
      {user && confirming && response === "yes" && <div className="space-y-3">
        {!datesLater && <label className="block text-sm font-medium">Arrival date<DateInput type="date" min={arrivalBounds?.min} max={arrivalBounds?.max} required={dateRequired} value={arrival} onInput={e => setArrival(e.currentTarget.value)} onChange={e => setArrival(e.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white p-3 text-base"/></label>}
        {!datesLater && <p className={arrivalOutsideWindow ? "text-xs text-red-800" : "text-xs text-stone-600"}>Choose a date in the 10 days before the final event day, or on the final day itself.</p>}
        <label className="flex min-h-11 items-center gap-3 text-sm text-stone-600"><input type="checkbox" checked={datesLater} onChange={e => setDatesLater(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>I’ll confirm my arrival date later</label>
        {!datesLater && <label className="flex min-h-11 items-center gap-3 text-xs text-stone-600"><input type="checkbox" checked={shareDates} onChange={e => setShareDates(e.target.checked)} className="h-5 w-5 shrink-0 accent-emerald-700"/>Let other invited guests see my arrival date</label>}
      </div>}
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
                  ? "Optional. Receive your access approval and event updates from Memorica."
                  : "Add your WhatsApp number in contact details to opt in."}
              </span>
            </span>
          </label>
        )}
        <button disabled={!response || busy || authLoading || (dateRequired && (!arrival || arrivalOutsideWindow))} className="min-h-12 w-full rounded-xl bg-emerald-800 px-4 font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : "Confirm RSVP"}</button>
      </>}
      {!user && <p role="status" className="text-xs text-stone-500">{checkingSession || authLoading ? "Checking your sign-in…" : "Choose a response to continue. If needed, you’ll be asked to sign in."}</p>}
      {user && !confirming && guest?.rsvpStatus === "yes" && <p className="rounded-xl bg-white p-3 text-sm text-emerald-900">{guestAccessLabel(guest.accessStatus,guest.rsvpStatus)}</p>}
      {user && !confirming && guest?.rsvpStatus && guest.rsvpStatus !== "pending" && <p className="text-xs text-stone-500">Previously saved: {guest.rsvpStatus.toUpperCase()}. Select an option to change your RSVP.</p>}
      {!feedAllowed && <p className="text-xs text-stone-500">RSVP Yes and host approval open your Wedding Circle.</p>}
      {feedAllowed && !inPrompt && <Link href={canManage ? `/events/${slug}/social` : "/?view=invited"} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline">{canManage ? "View wedding feed" : "My invited events"}</Link>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    </form>}
  </section>;
}
