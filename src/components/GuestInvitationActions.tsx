"use client";

import { useEffect, useState } from "react";
import { GuestDTO, InvitationLibraryItemDTO, WeddingDTO, encodeUserHintHeader } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { invitationOptions } from "@/lib/event-setup";
import InvitationSendPreview from "./invitations/InvitationSendPreview";

export default function GuestInvitationActions({ wedding, guests, onCompleted, initialLibraryItems }: {
  wedding: WeddingDTO;
  guests: GuestDTO[];
  onCompleted: (guestIds: string[]) => Promise<void>;
  initialLibraryItems?: InvitationLibraryItemDTO[] | null;
}) {
  const { user } = useAuth();
  const [libraryItems, setLibraryItems] = useState<InvitationLibraryItemDTO[] | null>(initialLibraryItems ?? null);
  const [action, setAction] = useState<"copy" | "send" | null>(null);
  const [invitationKey, setInvitationKey] = useState("");
  const [consent, setConsent] = useState(false);
  const [autoRetry, setAutoRetry] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState<"success" | "error" | "warning">("success");
  useEffect(() => {
    if (initialLibraryItems !== undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/weddings/${wedding.id}/invitations`, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
        });
        const data = (await response.json().catch(() => ({}))) as { items?: InvitationLibraryItemDTO[] };
        if (!cancelled && response.ok && Array.isArray(data.items)) setLibraryItems(data.items);
      } catch { /* Legacy invitation options remain available. */ }
    })();
    return () => { cancelled = true; };
  }, [wedding.id, user, initialLibraryItems]);
  const choices = libraryItems
    ? libraryItems.map(item => ({ key: item.linkKey, title: item.publicTitle || wedding.eventTitle, name: item.name, card: item.asset, target: item.target }))
    : invitationOptions(wedding).map(item => ({ ...item, name: item.title, target: item.key === "overall" ? "overall" : item.key }));
  const choice = choices.find(item => item.key === invitationKey);
  const missingPhone = guests.some(guest => !guest.phone);

  function open(next: "copy" | "send") {
    setInvitationKey(""); setConsent(false); setNotice(""); setNoticeType("success"); setAction(next);
  }
  async function complete() {
    if (!choice || !guests.length || busy || (action === "send" && (!consent || missingPhone))) return;
    setBusy(true); setNotice("");
    const completed: string[] = [];
    let queued = 0;
    const failures: string[] = [];
    try {
      if (action === "copy") {
        const links = guests.map(guest => {
          const url = new URL(`/invite/${wedding.slug}`, window.location.origin);
          url.searchParams.set("invitation", choice.key);
          url.searchParams.set("guest", guest.inviteToken);
          return guests.length === 1 ? url.toString() : `${guest.name}: ${url}`;
        });
        await navigator.clipboard.writeText(links.join("\n"));
        setNotice(`Copied ${guests.length} personal invitation link(s). No WhatsApp message was sent. Guests stay in Remaining until an invitation is sent or opened.`);
        setNoticeType("success");
        setAction(null);
        return;
      }
      for (const guest of guests) {
        try {
          const response = await fetch(`/api/weddings/${wedding.id}/whatsapp`, {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ guestId: guest.id, invitationKey: choice.key, consentConfirmed: true, autoRetryEnabled: autoRetry }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : `The send request failed (HTTP ${response.status}). Check the send status before retrying.`);
          if (data?.status !== "accepted" && data?.status !== "retry_scheduled") throw new Error("The send result could not be confirmed. Check the send status before retrying.");
          if (data.status === "retry_scheduled") queued++;
          completed.push(guest.id);
        } catch (error) {
          failures.push(`${guest.name}: ${error instanceof Error ? error.message : "Could not confirm the result. Check before retrying."}`);
        }
      }
      const result = completed.length
        ? `${completed.length - queued} invitation(s) accepted by WhatsApp. Delivery is not yet confirmed.${queued ? ` ${queued} invitation(s) queued for automatic sending after the waiting period.` : ""}`
        : "No accepted WhatsApp sends were confirmed. Check the send status before retrying.";
      setNotice([result, ...failures].join("\n"));
      setNoticeType(failures.length ? "error" : "success");
      // A failed send must not refresh/unmount the dialog and hide its error.
      if (completed.length) {
        try { await onCompleted(completed); }
        catch { setNotice([result, ...failures, "Could not refresh the guest list. Reload to check the accepted sends before retrying."].join("\n")); setNoticeType("warning"); }
      }
      if (!failures.length) setAction(null);
    } catch (error) {
      setNoticeType("error");
      setNotice(error instanceof Error ? error.message : "Unable to complete this action.");
    } finally { setBusy(false); }
  }

  return <>
    {guests.length > 0 && <div className="guest-selection-bar flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-[#ffffff] p-3">
      <span className="text-sm font-semibold">{guests.length} guest(s) selected</span>
      <button type="button" disabled={busy} onClick={() => open("send")} className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Send WhatsApp invitation</button>
      <button type="button" disabled={busy} onClick={() => open("copy")} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-40">Copy link{guests.length > 1 ? "s" : ""}</button>
    </div>}
    {notice && !action && <p role={noticeType === "error" ? "alert" : "status"} className={`whitespace-pre-line rounded-xl border p-3 text-sm ${noticeType === "error" ? "border-red-200 bg-red-50 text-red-800" : noticeType === "warning" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>{notice}</p>}
    {action && <div role="dialog" aria-modal="true" aria-label="Choose invitation for selected guests" className="sheet-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/40 sm:p-4 backdrop-blur-sm">
      <div className="sheet-panel w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#ffffff] p-5 sm:p-6 space-y-4">
        <h2 className="text-xl font-semibold">Which invitation would you like to {action === "send" ? "send" : "copy"}?</h2>
        <p className="text-sm text-stone-600">{action === "send" ? "Send directly from Memorica’s WhatsApp business number to" : "Create personal invitation links for"} {guests.length} selected guest(s).</p>
        <ul className="max-h-32 overflow-y-auto text-sm text-stone-600">{guests.map(guest => <li key={guest.id}>{guest.name} · {guest.phone || "No mobile number"}</li>)}</ul>
        <label className="block text-sm font-medium">Event or sub-event invitation<select disabled={busy} value={invitationKey} onChange={e => {setInvitationKey(e.target.value); setConsent(false);}} className="mt-2 w-full rounded-xl border border-stone-300 bg-white p-3">
          <option value="">Choose an invitation</option>{choices.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
        </select></label>
        {choice && <><InvitationSendPreview wedding={wedding} invitationKey={choice.key} libraryItems={libraryItems} disabled={busy}/>{action === "send" && <p className="text-sm text-stone-600">The approved wedding message includes {wedding.setup.groomName} &amp; {wedding.setup.brideName} and each guest’s personal invitation link.</p>}</>}
        {action === "send" && <>
          {missingPhone && <p role="alert" className="text-sm text-red-700">Every selected guest needs a mobile number before sending.</p>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)}/><span>These guests agreed to receive event invitations from Memorica on WhatsApp.</span></label>
          <label className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm"><input type="checkbox" checked={autoRetry} disabled={busy} onChange={e => setAutoRetry(e.target.checked)}/><span>Automatically retry confirmed Meta 131049 failures after 24 hours, up to three times. You can cancel scheduled retries from the guest list.</span></label>
        </>}
        {notice && <p role={noticeType === "error" ? "alert" : "status"} className={`whitespace-pre-line rounded-xl p-3 text-sm ${noticeType === "error" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>{notice}</p>}
        <div className="sheet-actions flex gap-3"><button type="button" disabled={busy} onClick={() => setAction(null)} className="rounded-xl border px-4 py-2">Cancel</button><button type="button" onClick={() => {void complete();}} disabled={busy || !choice || !guests.length || (action === "send" && (!consent || missingPhone))} className="rounded-xl bg-rose-700 px-4 py-2 font-semibold text-white disabled:opacity-40">{busy ? "Processing…" : action === "send" ? "Send invitation" : "Copy personal links"}</button></div>
      </div>
    </div>}
  </>;
}
