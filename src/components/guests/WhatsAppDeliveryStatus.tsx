"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Delivery = { guestId: string; invitationKey: string; status: string; error: string | null };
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
  return { deliveries, refresh, error, loading };
}

export function WhatsAppDeliveryStatus({ deliveries }: { deliveries: Delivery[] }) {
  const labels: Record<string, string> = {
    sending: "Sending", accepted: "Accepted · delivery unconfirmed", sent: "Sent · awaiting delivery",
    delivered: "Delivered", read: "Read", failed: "Failed", unconfirmed: "Send result unconfirmed",
  };
  return <div className="space-y-1">{deliveries.map(delivery => <div key={delivery.invitationKey}>
    <span className={`inline-flex rounded-full border px-2 py-1 text-xs ${delivery.status === "failed" ? "border-red-200 bg-red-50 text-red-800" : ["delivered","read"].includes(delivery.status) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      WhatsApp{delivery.invitationKey === "overall" ? " · Overall" : " · Ceremony"}: {labels[delivery.status] || "Status unavailable"}
    </span>
    {delivery.error && <p className="mt-1 break-words text-xs text-red-800">{delivery.error}</p>}
  </div>)}</div>;
}
