export const DELIVERY_LABELS: Record<string, string> = {
  prepared: "Queued", queued: "Queued", waiting_configuration: "Waiting for setup",
  sending: "Sending", accepted: "Accepted by WhatsApp", sent: "Sent", delivered: "Delivered", read: "Read",
  failed: "Failed", unconfirmed: "Delivery unconfirmed", cancelled: "Not sent",
};
export type DeliveryBucket = "queued" | "sending" | "accepted" | "sent" | "delivered" | "failed" | "unconfirmed" | "cancelled" | "unknown";
export type PostDeliverySummary = {
  total: number; counts: Record<DeliveryBucket, number>; updatedAt: string | null; configurationReady: boolean;
};
export function deliveryBucket(status: string): DeliveryBucket {
  if (["prepared", "queued", "waiting_configuration"].includes(status)) return "queued";
  if (status === "read") return "delivered";
  return ["sending", "accepted", "sent", "delivered", "failed", "unconfirmed", "cancelled"].includes(status)
    ? status as DeliveryBucket : "unknown";
}
export function summarizeDeliveries(rows: { status: string; updatedAt: Date | string }[], configurationReady: boolean): PostDeliverySummary {
  const counts: PostDeliverySummary["counts"] = {queued:0,sending:0,accepted:0,sent:0,delivered:0,failed:0,unconfirmed:0,cancelled:0,unknown:0};
  let latest = 0;
  for (const row of rows) { counts[deliveryBucket(row.status)]++; latest = Math.max(latest, new Date(row.updatedAt).getTime()); }
  return {total:rows.length,counts,updatedAt:latest ? new Date(latest).toISOString() : null,configurationReady};
}
export function deliveryIsActive(summary: PostDeliverySummary) {
  const c = summary.counts;
  return Boolean((c.queued && summary.configurationReady) || c.sending || c.accepted || c.sent);
}
