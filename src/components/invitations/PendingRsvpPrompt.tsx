"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { validPhone } from "@/lib/contact-validation";
import { formatWeddingDateRange } from "@/lib/types";
import { pendingRsvpEvents, rsvpPromptKey } from "@/lib/pending-rsvp";
import GuestRsvp from "./GuestRsvp";
import type { InvitedWeddingSummary } from "@/lib/auth-status";

type PromptEvent = Pick<InvitedWeddingSummary, "id" | "slug" | "eventTitle" | "date" | "endDate" | "venue" | "setup" | "myInvitationKey" | "myInviteToken" | "myRsvpStatus" | "myAccessStatus" | "myWhatsAppConsentNumber">;

export default function PendingRsvpPrompt({ signInSession, suspended }: { signInSession: string | null; suspended: boolean }) {
  const { user, invitedWeddings, hostedWeddings, loading } = useAuth();
  const pathname = usePathname();
  const query = useSearchParams();
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState("");
  const [notice, setNotice] = useState("");
  const [publicEvent, setPublicEvent] = useState<PromptEvent | null>(null);
  const [completedRequest, setCompletedRequest] = useState("");
  const shown = useRef(new Set<string>());
  const dialog = useRef<HTMLDialogElement>(null);
  const requestedSlug = pathname === "/" && query.get("rsvp") === "confirm" ? query.get("rsvpEvent") : null;
  const requestedInvitation = query.get("rsvpInvitation") || "overall";
  const claimRejected = query.get("invite_claim") === "already_claimed";
  const loginScope = user ? rsvpPromptKey(user.id, signInSession) : "";
  const requestKey = requestedSlug ? `${loginScope}:confirm:${requestedSlug}:${requestedInvitation}` : "";
  const confirmRequested = Boolean(requestKey && !claimRejected && completedRequest !== requestKey);
  const preferredSlug = requestedSlug || (pathname.startsWith("/invite/") ? pathname.split("/")[2] : undefined);
  const pending: PromptEvent[] = pendingRsvpEvents(invitedWeddings, preferredSlug, confirmRequested);
  if (confirmRequested && publicEvent && publicEvent.slug === requestedSlug && !invitedWeddings.some(event => event.slug === requestedSlug)) pending.unshift(publicEvent);
  const pendingIds = pending.map(event => event.id).join(",");
  const scopeKey = confirmRequested ? requestKey : loginScope;
  const profileReady = Boolean(user?.name.trim() && validPhone(user.whatsappPhone || ""));
  // Shared invitation pages have their own RSVP form. Keep it visible on arrival.
  const paused = suspended || !profileReady || pathname.startsWith("/invite/") || pathname.startsWith("/preview/");

  // A public invitation can start sign-in before the guest has a membership.
  // Read the same public invitation here; membership is still created only by
  // an explicit, authenticated RSVP through the existing server boundary.
  const knownEvent = [...invitedWeddings, ...hostedWeddings].some(event => event.slug === requestedSlug);
  useEffect(() => {
    setPublicEvent(null);
    if (!user || loading || !requestedSlug || knownEvent || claimRejected) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(requestedSlug)}?${new URLSearchParams({invitation: requestedInvitation})}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        const data = await res.json();
        if (!res.ok || controller.signal.aborted || data.viewerAccess.canManage || data.personalizedGuest?.claimedByOther) return;
        setPublicEvent({ ...data.wedding, myInvitationKey: data.wedding.selectedInvitationKey, myInviteToken: data.personalizedGuest?.inviteToken, myWhatsAppConsentNumber: data.personalizedGuest?.whatsappConsentNumber, myRsvpStatus: data.personalizedGuest?.rsvpStatus || "pending", myAccessStatus: data.personalizedGuest?.accessStatus || "pending" });
      } catch { /* An unavailable public invitation must not block the dashboard. */ }
    })();
    return () => controller.abort();
  }, [user?.id, loading, requestedSlug, requestedInvitation, knownEvent, claimRejected]);

  useEffect(() => {
    if (!user) { setOpen(false); setNotice(""); return; }
    if (loading || paused) return;
    if (!pendingIds) { setOpen(false); return; }
    if (shown.current.has(scopeKey)) return;
    try { if (sessionStorage.getItem(scopeKey)) { shown.current.add(scopeKey); return; } } catch { /* The ref still prevents repeat prompts. */ }
    shown.current.add(scopeKey);
    try { sessionStorage.setItem(scopeKey, "shown"); } catch { /* Storage is optional. */ }
    // An explicit return also fulfils this login's automatic prompt. Refreshes
    // must not immediately reopen a second popup after dismissal/submission.
    shown.current.add(loginScope);
    try { sessionStorage.setItem(loginScope, "shown"); } catch { /* Storage is optional. */ }
    setNotice(""); setActiveId(""); setOpen(true);
  }, [user?.id, scopeKey, loginScope, loading, paused, pendingIds]);

  useEffect(() => {
    if (open && !paused) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open, paused, pendingIds]);

  const confirmation = notice ? <div role="status" className="fixed bottom-5 left-1/2 z-[100] flex w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 shadow-xl"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss RSVP confirmation" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-emerald-200"><X size={18}/></button></div> : null;
  if (!open || !user || !pending.length) return user ? confirmation : null;
  const event = pending.find(item => item.id === activeId) || pending[0];
  const targetKey = (event.slug === requestedSlug ? requestedInvitation : event.myInvitationKey) || "overall";
  const invitationKey = /^[a-zA-Z0-9_-]{1,100}$/.test(targetKey) ? targetKey : "overall";
  const returningFromEvent = query.get("rsvp") === "confirm" && (event.slug === requestedSlug || pathname === `/invite/${event.slug}`);
  return <>{confirmation}<dialog ref={dialog} onCancel={() => setOpen(false)} aria-labelledby="pending-rsvp-title" className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-3xl border border-emerald-100 bg-white p-5 shadow-2xl backdrop:bg-stone-950/50 sm:p-6">
    <div className="flex items-start justify-between gap-3"><div><h2 id="pending-rsvp-title" className="font-serif text-2xl text-emerald-950">You’re invited</h2><p className="mt-1 text-sm text-stone-600">{confirmRequested && event.slug === requestedSlug ? "Review your response and confirm your RSVP." : `${pending.length} ${pending.length === 1 ? "event is" : "events are"} waiting for your RSVP.`}</p></div><button type="button" onClick={() => setOpen(false)} aria-label="Close RSVP invitations" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border text-stone-500"><X size={18}/></button></div>
    {pending.length > 1 && <div role="group" aria-label="Invitations awaiting RSVP" className="mt-4 flex flex-wrap gap-2">{pending.map(item => <button key={item.id} type="button" aria-pressed={event.id === item.id} onClick={() => setActiveId(item.id)} className={`min-h-11 max-w-full break-words rounded-xl border px-3 py-2 text-sm ${event.id === item.id ? "border-emerald-800 bg-emerald-800 text-white" : "border-stone-300 text-stone-700"}`}>{item.eventTitle}</button>)}</div>}
    <div className="mt-4 rounded-xl bg-stone-50 p-3"><h3 className="break-words font-serif text-xl text-emerald-950">{event.eventTitle}</h3><p className="mt-1 text-xs text-stone-600">{formatWeddingDateRange(event.date, event.endDate)} · {event.venue}</p></div>
    {notice && <p className="mt-3 text-sm text-emerald-800">{notice}</p>}
    <p className="mt-3 text-sm text-stone-600">{event.myRsvpStatus === "pending" ? "Your RSVP has not been submitted yet." : `Currently saved: ${event.myRsvpStatus.toUpperCase()}. Your new choice is saved only after you confirm.`}</p>
    <GuestRsvp key={event.id} inPrompt slug={event.slug} invitationKey={invitationKey} inviteToken={event.myInviteToken} savedConsentNumber={event.myWhatsAppConsentNumber} savedRsvpStatus={event.myRsvpStatus} guest={null} canViewUpdates={false} confirmAfterSignIn={returningFromEvent} onSaved={async response => {
      setNotice(`Your RSVP for ${event.eventTitle} was saved${response ? `: ${response.toUpperCase()}` : ""}.`);
      if (event.slug === requestedSlug) setCompletedRequest(requestKey);
    }}/>
    <button type="button" onClick={() => setOpen(false)} className="mt-3 min-h-11 w-full text-sm text-stone-500 underline">I’ll respond later</button>
  </dialog></>;
}
