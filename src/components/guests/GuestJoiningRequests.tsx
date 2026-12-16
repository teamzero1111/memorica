"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, UserCheck } from "lucide-react";

interface JoiningRequest {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  rsvpStatus: string;
  accessStatus: string;
  phoneConflict: boolean;
  notification: { status: string; error: string | null } | null;
  notificationEligible: boolean;
  notificationNeedsPreparation: boolean;
}
interface RequestList {
  requests: JoiningRequest[];
  pendingCount: number;
  notificationsConfigured: boolean;
}
type Decision = "approve" | "decline" | "revoke";

export default function GuestJoiningRequests({ eventId, onChanged, onReview }: {
  onReview?: () => void;
  eventId: string;
  onChanged: () => Promise<void>;
}) {
  const [data, setData] = useState<RequestList | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("pending");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/weddings/${eventId}/approvals`, { cache: "no-store" });
      const value = await res.json();
      if (!res.ok) throw Error(value.error || "Could not load joining requests.");
      setData(value);
      // A guest may withdraw their Yes while the host is reviewing the list.
      setSelected(previous => previous.filter(id => value.requests.some((guest: JoiningRequest) =>
        guest.id === id && guest.accessStatus === "pending" && guest.rsvpStatus === "yes"
      )));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load joining requests.");
    }
  }, [eventId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const requests = (data?.requests || []).filter(guest => filter === "pending"
    ? guest.accessStatus === "pending" && guest.rsvpStatus === "yes"
    : filter === "approved" ? guest.accessStatus === "approved"
    : ["declined", "revoked"].includes(guest.accessStatus));
  const selectable = requests.filter(guest => !guest.phoneConflict).slice(0, 100);
  const allSelected = selectable.length > 0 && selectable.every(guest => selected.includes(guest.id));

  async function retryNotification(guestId: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/weddings/${eventId}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_notification", guestId }),
      });
      const value = await res.json();
      if (!res.ok) throw Error(value.error || "Could not prepare the approval notification.");
      setData(value);
      const outcome = value.retry?.status;
      if (outcome === "prepared") {
        setNotice("Approval notification prepared. No WhatsApp message has been sent.");
      } else if (outcome === "already_prepared") {
        const existing = value.retry?.notificationStatus
          ? ` (${String(value.retry.notificationStatus).replaceAll("_", " ")})`
          : "";
        setNotice(`Approval notification was already prepared${existing}. Nothing was changed or sent.`);
      } else if (outcome === "no_longer_eligible") {
        setNotice("This guest no longer meets the WhatsApp notification rules. No notification was prepared or sent.");
      } else {
        setNotice("Approval notification preparation failed. No WhatsApp message was sent; try again later.");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare the approval notification.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: Decision, ids: string[]) {
    if (busy || !ids.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/weddings/${eventId}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, guestIds: ids }),
      });
      const value = await res.json();
      if (!res.ok) throw Error(value.error || "The decision could not be saved. Refresh before trying again.");
      setData(value);
      setSelected([]);
      setNotice(`${ids.length} ${ids.length === 1 ? "decision" : "decisions"} saved. ${decision === "approve"
        ? "Wedding Circle access is now available. Approval notifications are prepared only for eligible guests who opted in; WhatsApp delivery stays disabled until configured."
        : "Access updated."}`);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  }

  if (onReview && !data?.pendingCount && !error) return null;
  return <section className="overflow-hidden rounded-2xl border border-emerald-200 bg-white">
    <button type="button" aria-expanded={expanded} onClick={() => onReview ? onReview() : setExpanded(!expanded)} className="flex min-h-16 w-full items-center justify-between gap-3 p-4 text-left">
      <span className="flex items-center gap-3">
        <UserCheck className="text-emerald-700" size={22}/>
        <span>
          <span className="block font-serif text-xl">Joining requests</span>
          <span aria-live="polite" className="text-sm text-stone-500">{data ? `${data.pendingCount} waiting for your approval` : "Checking requests…"}</span>
        </span>
      </span>
      <ChevronDown className={expanded ? "rotate-180" : ""}/>
    </button>
    {expanded && <div className="space-y-4 border-t border-emerald-100 p-4 sm:p-5">
      <p className="text-sm text-stone-600">Guests have saved their RSVP. Approve them to open your Wedding Circle. Phone numbers are supplied by guests.</p>
      <div role="group" aria-label="Joining request filters" className="flex flex-wrap gap-2">
        {[["pending", "Waiting"], ["approved", "Approved"], ["declined", "Declined / removed"]].map(([key, label]) =>
          <button type="button" key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setSelected([]); }} className={`min-h-11 rounded-xl border px-3 text-sm ${filter === key ? "bg-emerald-800 text-white" : "text-stone-700"}`}>{label}</button>
        )}
        <button type="button" onClick={() => void load()} className="min-h-11 px-3 text-sm text-emerald-800 underline">Refresh requests</button>
      </div>
      {data && !data.notificationsConfigured && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">WhatsApp approval delivery is disabled until the separate approved template is confirmed. Guests can access Wedding Circle as soon as you approve them.</p>}
      {filter === "pending" && requests.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={allSelected} disabled={busy} onChange={e => setSelected(e.target.checked ? selectable.map(guest => guest.id) : [])} className="h-5 w-5 accent-emerald-700"/>
          Select waiting requests (up to 100)
        </label>
        <button type="button" disabled={busy || !selected.length} onClick={() => void decide("approve", selected)} className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-40">Approve selected ({selected.length})</button>
        <button type="button" disabled={busy || !selected.length} onClick={() => void decide("decline", selected)} className="min-h-11 rounded-xl border px-4 text-sm disabled:opacity-40">Decline selected</button>
      </div>}
      {requests.map(guest => <article key={guest.id} className="rounded-xl border border-stone-200 p-4">
        <div className="flex items-start gap-3">
          {filter === "pending" && <input type="checkbox" aria-label={`Select ${guest.name}`} checked={selected.includes(guest.id)} disabled={busy || (!selected.includes(guest.id) && selected.length >= 100)} onChange={e => setSelected(previous => e.target.checked ? [...previous, guest.id] : previous.filter(id => id !== guest.id))} className="mt-3 h-5 w-5 shrink-0 accent-emerald-700"/>}
          <div className="min-w-0 flex-1">
            <p className="break-words font-semibold">{guest.name}</p>
            <p className="break-all text-xs text-stone-500">{guest.email}</p>
            <p className="mt-1 text-sm text-stone-600">{guest.phone || "No communication number"} · RSVP {guest.rsvpStatus.toUpperCase()}</p>
            {guest.phoneConflict && <p className="mt-2 text-xs text-amber-800">Another account uses this number. Check with the guest before approving.</p>}
            {guest.notification && <p className="mt-2 text-xs text-stone-500">Approval WhatsApp: {["queued", "waiting_configuration", "prepared"].includes(guest.notification.status) ? "prepared (not sent yet)" : guest.notification.status.replaceAll("_", " ")}{guest.notification.error ? ` — ${guest.notification.error}` : ""}</p>}
            {!guest.notification && guest.accessStatus === "approved" && guest.notificationNeedsPreparation && <p className="mt-2 text-xs text-amber-800">Approval notification has not been prepared yet.</p>}
            {!guest.notification && guest.accessStatus === "approved" && guest.rsvpStatus === "yes" && !guest.notificationNeedsPreparation && <p className="mt-2 text-xs text-stone-500">Approval notification not prepared: this guest does not currently meet the WhatsApp rules (valid WhatsApp number and explicit update opt-in required).</p>}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {guest.rsvpStatus === "yes" && guest.accessStatus !== "approved" && <button type="button" disabled={busy} onClick={() => void decide("approve", [guest.id])} className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-40">{["declined", "revoked"].includes(guest.accessStatus) ? "Approve access" : "Approve"}</button>}
          {guest.accessStatus === "pending" && <button type="button" disabled={busy} onClick={() => void decide("decline", [guest.id])} className="min-h-11 rounded-xl border px-4 text-sm">Decline</button>}
          {guest.accessStatus === "approved" && <button type="button" disabled={busy} onClick={() => void decide("revoke", [guest.id])} className="min-h-11 rounded-xl border px-4 text-sm text-red-800">Remove access</button>}
          {guest.accessStatus === "approved" && !guest.notification && guest.notificationNeedsPreparation && <button type="button" disabled={busy} onClick={() => void retryNotification(guest.id)} className="min-h-11 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-semibold text-emerald-900 disabled:opacity-40">Retry notification preparation</button>}
        </div>
      </article>)}
      {data && !requests.length && <p className="py-3 text-sm text-stone-500">No guests in this section.</p>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    </div>}
    {error && <p role="alert" className="px-4 pb-4 text-sm text-red-800">{error}</p>}
  </section>;
}
