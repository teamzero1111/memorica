"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Delivery = { id?: string; guestId: string; invitationKey: string; status: string; error: string | null; errorCode?: number | null; autoRetryEnabled?: boolean; retryCount?: number; nextRetryAt?: string | null; retryStoppedReason?: string | null };
export function useWhatsAppDeliveryStatus(weddingId: string, enabled: boolean) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    try {
      const response = await fetch(`/api/weddings/${weddingId}/whatsapp`, { cache: "no-store", credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.deliveries)) throw new Error("Unable to refresh WhatsApp delivery status. Try again later.");
      if (generation.current === current) { setDeliveries(data.deliveries); setError(""); }
    } catch {
      if (generation.current === current) setError("Unable to refresh WhatsApp delivery status. Try again later.");
    } finally { if (generation.current === current) setLoading(false); }
  }, [weddingId]);
  useEffect(() => {
    setDeliveries([]); setError("");
    if (enabled) void refresh();
    return () => { generation.current++; };
  }, [enabled, refresh]);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 20000);
    return () => window.clearInterval(timer);
  }, [enabled, refresh]);
  const changeRetry = useCallback(async (deliveryId: string, enabled: boolean) => {
    const response = await fetch(`/api/weddings/${weddingId}/whatsapp`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({deliveryId,enabled}) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not update the automatic retry.");
    await refresh();
  }, [weddingId, refresh]);
  return { deliveries, refresh, error, loading, changeRetry };
}

export function WhatsAppDeliveryStatus({ deliveries, onRetryChange }: { deliveries: Delivery[]; onRetryChange?: (id: string, enabled: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  async function change(delivery: Delivery, enabled: boolean) {
    if (!delivery.id || !onRetryChange) return;
    setBusy(delivery.id); setActionError("");
    try { await onRetryChange(delivery.id, enabled); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "Could not update the retry."); }
    finally { setBusy(""); }
  }
  const labels: Record<string, string> = {
    sending: "Sending", accepted: "Accepted · delivery unconfirmed", sent: "Sent · awaiting delivery",
    delivered: "Delivered", read: "Read", failed: "Failed", unconfirmed: "Send result unconfirmed", queued: "Queued · recipient waiting period",
  };
  return <div className="space-y-1">{deliveries.map(delivery => <div key={delivery.invitationKey}>
    <span className={`inline-flex rounded-full border px-2 py-1 text-xs ${delivery.status === "failed" ? "border-red-200 bg-red-50 text-red-800" : ["delivered","read"].includes(delivery.status) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      WhatsApp{delivery.invitationKey === "overall" ? " · Overall" : " · Ceremony"}: {labels[delivery.status] || "Status unavailable"}
    </span>
    {delivery.error && <p className="mt-1 break-words text-xs text-red-800">{delivery.error}</p>}
    {delivery.autoRetryEnabled && delivery.nextRetryAt && <div className="mt-2 space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      <p className="font-semibold">Automatic retry scheduled</p>
      <p>Next attempt: {new Date(delivery.nextRetryAt).toLocaleString("en-IN", {dateStyle:"medium",timeStyle:"short"})}</p>
      <p className="text-xs">Retries used: {delivery.retryCount || 0} of 3. The scheduler sends after this time; there may be a short delay.</p>
      {onRetryChange && delivery.id && <button type="button" disabled={Boolean(busy)} onClick={() => void change(delivery, false)} className="min-h-11 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50">{busy === delivery.id ? "Updating…" : "Cancel automatic retry"}</button>}
    </div>}
    {delivery.retryStoppedReason === "cancelled" && <p className="mt-1 text-xs text-stone-600">Automatic retries cancelled.</p>}
    {delivery.retryStoppedReason === "limit_reached" && <p className="mt-1 text-xs font-semibold text-amber-900">Three automatic retries used. Please review this invitation.</p>}
    {delivery.retryStoppedReason === "needs_attention" && delivery.autoRetryEnabled === false && <p className="mt-1 text-xs text-amber-900">Automatic retry stopped. Review the event, RSVP, recipient and invitation setup.</p>}
    {delivery.status === "failed" && !delivery.autoRetryEnabled && (delivery.retryCount || 0) < 3 && (delivery.errorCode === 131049 || /code 131049\b/.test(delivery.error || "")) && onRetryChange && delivery.id && <button type="button" disabled={Boolean(busy)} onClick={() => void change(delivery, true)} className="mt-2 min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-emerald-800 disabled:opacity-50">{busy === delivery.id ? "Scheduling…" : "Enable 24-hour automatic retries"}</button>}
  </div>)}{actionError && <p role="alert" className="mt-2 text-xs text-red-800">{actionError}</p>}</div>;
}
