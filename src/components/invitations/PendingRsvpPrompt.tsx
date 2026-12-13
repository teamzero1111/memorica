"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { validPhone } from "@/lib/contact-validation";
import { invitationOptions } from "@/lib/event-setup";
import { formatWeddingDateRange } from "@/lib/types";
import { pendingRsvpEvents, rsvpPromptKey } from "@/lib/pending-rsvp";
import GuestRsvp from "./GuestRsvp";
import type { InvitedWeddingSummary } from "@/lib/auth-status";

type PromptEvent = Pick<InvitedWeddingSummary, "id" | "slug" | "eventTitle" | "date" | "endDate" | "venue" | "setup" | "myInvitationKey" | "myInviteToken">;

export default function PendingRsvpPrompt({ signInSession, suspended }: { signInSession: string | null; suspended: boolean }) {
  const { user, invitedWeddings, hostedWeddings, loading } = useAuth();
  const pathname = usePathname();
  const query = useSearchParams();
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState("");
  const [notice, setNotice] = useState("");
  const [publicEvent, setPublicEvent] = useState<PromptEvent | null>(null);
  const shown = useRef(new Set<string>());
  const dialog = useRef<HTMLDialogElement>(null);
  const requestedSlug = pathname === "/" && query.get("rsvp") === "confirm" ? query.get("rsvpEvent") : null;
  const preferredSlug = requestedSlug || (pathname.startsWith("/invite/") ? pathname.split("/")[2] : undefined);
  const pending: PromptEvent[] = pendingRsvpEvents(invitedWeddings, preferredSlug);
  if (publicEvent && publicEvent.slug === requestedSlug && !invitedWeddings.some(event => event.slug === requestedSlug)) pending.unshift(publicEvent);
  const pendingIds = pending.map(event => event.id).join(",");
  const scopeKey = user ? rsvpPromptKey(user.id, signInSession) : "";
  const profileReady = Boolean(user?.name.trim() && validPhone(user.whatsappPhone || ""));
  const paused = suspended || !profileReady || pathname.startsWith("/preview/");

  // A public invitation can start sign-in before the guest has a membership.
  // Read the same public invitation here; membership is still created only by
  // an explicit, authenticated RSVP through the existing server boundary.
  const knownEvent = [...invitedWeddings, ...hostedWeddings].some(event => event.slug === requestedSlug);
  const requestedInvitation = query.get("rsvpInvitation") || "overall";
  const claimRejected = query.get("invite_claim") === "already_claimed";
  useEffect(() => {
    setPublicEvent(null);
    if (!user || loading || !requestedSlug || knownEvent || claimRejected) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(requestedSlug)}?${new URLSearchParams({invitation: requestedInvitation})}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        const data = await res.json();
        if (!res.ok || controller.signal.aborted || data.viewerAccess.canManage || (data.personalizedGuest && data.personalizedGuest.rsvpStatus !== "pending")) return;
        setPublicEvent({ ...data.wedding, myInvitationKey: data.wedding.selectedInvitationKey, myInviteToken: data.personalizedGuest?.inviteToken });
      } catch { /* An unavailable public invitation must not block the dashboard. */ }
    })();
    return () => controller.abort();
  }, [user?.id, loading, requestedSlug, requestedInvitation, knownEvent, claimRejected]);

  useEffect(() => {
    if (!user) { setOpen(false); return; }
    if (loading || paused) return;
    if (!pendingIds) { setOpen(false); return; }
    if (shown.current.has(scopeKey)) return;
    try { if (sessionStorage.getItem(scopeKey)) { shown.current.add(scopeKey); return; } } catch { /* The ref still prevents repeat prompts. */ }
    shown.current.add(scopeKey);
    try { sessionStorage.setItem(scopeKey, "shown"); } catch { /* Storage is optional. */ }
    setNotice(""); setActiveId(""); setOpen(true);
  }, [user?.id, scopeKey, loading, paused, pendingIds]);

  useEffect(() => {
    if (open && !paused) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open, paused]);

  if (!open || !user || !pending.length) return null;
  const event = pending.find(item => item.id === activeId) || pending[0];
  const choices = invitationOptions(event);
  const targetKey = event.slug === requestedSlug ? requestedInvitation : event.myInvitationKey;
  const invitationKey = choices.some(choice => choice.key === targetKey) ? targetKey! : "overall";
  const returningFromEvent = query.get("rsvp") === "confirm" && (event.slug === requestedSlug || pathname === `/invite/${event.slug}`);
  return <dialog ref={dialog} onCancel={() => setOpen(false)} aria-labelledby="pending-rsvp-title" className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-3xl border border-emerald-100 bg-white p-5 shadow-2xl backdrop:bg-stone-950/50 sm:p-6">
    <div className="flex items-start justify-between gap-3"><div><h2 id="pending-rsvp-title" className="font-serif text-2xl text-emerald-950">You’re invited</h2><p className="mt-1 text-sm text-stone-600">{pending.length} {pending.length === 1 ? "event is" : "events are"} waiting for your RSVP.</p></div><button type="button" onClick={() => setOpen(false)} aria-label="Close RSVP invitations" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border text-stone-500"><X size={18}/></button></div>
    {pending.length > 1 && <div role="group" aria-label="Invitations awaiting RSVP" className="mt-4 flex flex-wrap gap-2">{pending.map(item => <button key={item.id} type="button" aria-pressed={event.id === item.id} onClick={() => setActiveId(item.id)} className={`min-h-11 max-w-full break-words rounded-xl border px-3 py-2 text-sm ${event.id === item.id ? "border-emerald-800 bg-emerald-800 text-white" : "border-stone-300 text-stone-700"}`}>{item.eventTitle}</button>)}</div>}
    <div className="mt-4 rounded-xl bg-stone-50 p-3"><h3 className="break-words font-serif text-xl text-emerald-950">{event.eventTitle}</h3><p className="mt-1 text-xs text-stone-600">{formatWeddingDateRange(event.date, event.endDate)} · {event.venue}</p></div>
    {notice && <p role="status" className="mt-3 text-sm text-emerald-800">{notice}</p>}
    <GuestRsvp key={event.id} inPrompt slug={event.slug} invitationKey={invitationKey} inviteToken={event.myInviteToken} guest={null} canViewUpdates={false} confirmAfterSignIn={returningFromEvent} onSaved={async () => setNotice(`Your RSVP for ${event.eventTitle} was saved.`)}/>
    <button type="button" onClick={() => setOpen(false)} className="mt-3 min-h-11 w-full text-sm text-stone-500 underline">I’ll respond later</button>
  </dialog>;
}
