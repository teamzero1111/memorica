"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import DateInput from "@/components/DateInput";
import { useAuth } from "@/components/AuthProvider";
import { readRsvpDraft, writeRsvpDraft } from "@/lib/rsvp-draft";
import type { RsvpStatus } from "@/lib/types";
import { InvitationUpdatesPrompt } from "./WeddingEnvelope";

export interface RsvpGuest {
  id: string; name: string; inviteToken: string; rsvpStatus: RsvpStatus;
  plannedArrival?: string | null; plannedDeparture?: string | null;
  sharePlannedDates: boolean; claimedByOther?: boolean;
}

export default function GuestRsvp({ slug, invitationKey, inviteToken, guest, revealed, canViewUpdates, onSaved, preview = false }: {
  slug: string; invitationKey: string; inviteToken?: string; guest: RsvpGuest | null; revealed: boolean;
  canViewUpdates: boolean; onSaved: () => Promise<void>;
  preview?: boolean;
}) {
  const { user: account, loading: accountLoading, authModalOpen, openAuthModal, editContactDetails, signOut, refreshAuth } = useAuth();
  const user = preview ? null : account;
  const authLoading = preview ? false : accountLoading;
  const draftKey = `memorica:rsvp:${slug}:${invitationKey}:${preview ? "preview" : "live"}`;
  const [draft] = useState(() => readRsvpDraft(draftKey));
  const [response, setResponse] = useState<Exclude<RsvpStatus, "pending"> | null>(draft?.response || (guest?.rsvpStatus !== "pending" ? guest?.rsvpStatus || null : null));
  const [arrival, setArrival] = useState(draft?.arrival ?? guest?.plannedArrival?.slice(0,10) ?? "");
  const [departure, setDeparture] = useState(draft?.departure ?? guest?.plannedDeparture?.slice(0,10) ?? "");
  const [datesLater, setDatesLater] = useState(draft?.datesLater ?? !guest?.plannedArrival);
  const [shareDates, setShareDates] = useState(draft?.shareDates ?? guest?.sharePlannedDates ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewNotice, setPreviewNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const [accessAfterSave, setAccessAfterSave] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const prompted = useRef(false);
  const guestToken = inviteToken || guest?.inviteToken;
  useEffect(() => { setSaved(false); setAccessAfterSave(false); }, [user?.id]);

  const signIn = useCallback(() => {
    if (preview) { setPreviewNotice("Preview only. Guests sign in with Google, add their name and WhatsApp number, then confirm their RSVP. No response was saved."); return; }
    writeRsvpDraft(draftKey, { response, arrival, departure, datesLater, shareDates, savedAt: Date.now() });
    openAuthModal({ title: "Submit your RSVP & stay updated", subtitle: "Continue with Google to confirm your response and get the latest wedding updates.", claimInviteToken: guestToken, dismissLabel: "Keep viewing" });
  }, [draftKey, response, arrival, departure, datesLater, shareDates, openAuthModal, guestToken, preview]);

  useEffect(() => {
    if (preview || user || authLoading || authModalOpen || !revealed || !bottom.current || prompted.current) return;
    try { if (sessionStorage.getItem(`memorica:prompt:${slug}`)) return; } catch { /* A ref still prevents repeat prompts. */ }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(entries => {
      clearTimeout(timer);
      if (!entries.some(entry => entry.isIntersecting) || prompted.current) return;
      timer = setTimeout(() => {
        prompted.current = true;
        try { sessionStorage.setItem(`memorica:prompt:${slug}`, "shown"); } catch { /* Storage is optional. */ }
        signIn(); observer.disconnect();
      }, 700);
    }, { threshold: 0.5 });
    observer.observe(bottom.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [user, authLoading, authModalOpen, revealed, slug, signIn, preview]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!user) { signIn(); return; }
    if (!response) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/invite/${slug}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rsvpStatus: response, inviteToken: guestToken, invitationKey,
          plannedArrival: response === "yes" && !datesLater ? arrival : null,
          plannedDeparture: response === "yes" && !datesLater ? departure : null,
          sharePlannedDates: response === "yes" && !datesLater && shareDates }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "profile_required") editContactDetails();
        if (data.code === "sign_in_required") signIn();
        throw new Error(data.error || "Could not save your RSVP. Try again.");
      }
      try { sessionStorage.removeItem(draftKey); } catch { /* Storage is optional. */ }
      setSaved(true); setAccessAfterSave(true);
      await refreshAuth(); await onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save your RSVP."); }
    finally { setBusy(false); }
  }
  return <>
    <section aria-labelledby="rsvp-heading" className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5">
      <h2 id="rsvp-heading" className="font-serif text-2xl text-emerald-950">{saved ? "Your RSVP is saved" : "Will you celebrate with us?"}</h2>
      {guest?.claimedByOther ? <div className="mt-3 space-y-3 text-sm text-stone-600"><p>This invitation is linked to a Google account. Use the same account to submit or edit its RSVP.</p><button type="button" onClick={() => user ? void signOut() : signIn()} className="min-h-11 font-semibold text-emerald-800 underline">{user ? "Sign out & use the invited account" : "Sign in with the invited account"}</button></div>
      : saved ? <div className="mt-3 space-y-3"><p role="status" className="flex items-center gap-2 text-sm text-emerald-900"><CheckCircle2 size={18}/>Response: {response === "yes" ? "Yes, attending" : response === "no" ? "No, unable to attend" : "Maybe"}{response === "yes" && !datesLater && ` · ${arrival} – ${departure}`}</p><div className="flex flex-wrap gap-3"><Link href={`/events/${slug}/social`} className="inline-flex min-h-11 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">View wedding updates</Link><button type="button" onClick={() => setSaved(false)} className="min-h-11 px-2 text-sm font-semibold text-emerald-800 underline">Edit RSVP</button></div></div>
      : <form onSubmit={submit} className="mt-4 space-y-4">
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Your RSVP response">{(["yes", "no", "maybe"] as const).map(value => <button type="button" key={value} aria-pressed={response === value} onClick={() => { setResponse(value); setError(""); }} className={`min-h-12 rounded-xl border px-3 text-base font-semibold ${response === value ? "border-emerald-800 bg-emerald-800 text-white" : "border-stone-300 bg-white text-stone-700"}`}>{value === "yes" ? "Yes" : value === "no" ? "No" : "Maybe"}</button>)}</div>
        {response === "yes" && <div className="space-y-3">
          <label className="flex min-h-11 items-center gap-3 text-sm text-stone-600"><input type="checkbox" checked={datesLater} onChange={e => setDatesLater(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>I’ll confirm my travel dates later</label>
          {!datesLater && <><div className="grid grid-cols-2 gap-3"><label className="min-w-0 text-sm font-medium">Arrival<DateInput type="date" required value={arrival} onInput={e => setArrival(e.currentTarget.value)} onChange={e => setArrival(e.target.value)} className="mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 bg-white p-2 text-base"/></label><label className="min-w-0 text-sm font-medium">Departure<DateInput type="date" required min={arrival || undefined} value={departure} onInput={e => setDeparture(e.currentTarget.value)} onChange={e => setDeparture(e.target.value)} className="mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 bg-white p-2 text-base"/></label></div><label className="flex min-h-11 items-center gap-3 text-xs text-stone-600"><input type="checkbox" checked={shareDates} onChange={e => setShareDates(e.target.checked)} className="h-5 w-5 shrink-0 accent-emerald-700"/>Let other invited guests see my travel dates</label></>}
        </div>}
        {user ? <div className="flex items-center justify-between gap-2 text-xs text-stone-500"><span className="min-w-0 break-words">Replying as {user.name}</span><button type="button" onClick={editContactDetails} className="min-h-11 shrink-0 text-emerald-800 underline">Edit contact details</button></div> : <p className="text-xs text-stone-500">Sign in with Google to save your response. Your invitation stays open to view.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {previewNotice && <p role="status" className="text-sm text-emerald-800">{previewNotice}</p>}
        <button disabled={!response || busy || authLoading} className="min-h-12 w-full rounded-xl bg-emerald-800 px-4 font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : user ? "Submit RSVP" : "Sign in to submit RSVP"}</button>
      </form>}
    </section>
    <InvitationUpdatesPrompt signedIn={Boolean(user)} canViewUpdates={canViewUpdates || accessAfterSave} updatesUrl={`/events/${slug}/social`} onSignIn={signIn}/>
    <div ref={bottom} className="h-4" aria-hidden="true"/>
  </>;
}
