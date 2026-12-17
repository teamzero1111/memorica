// Server-only configuration for notification templates; invitation settings
// must not be required to send an access approval or a timeline notification.
import { whatsappConfig } from "./whatsapp";

export type TimelineNotificationKind = "host_update" | "general_post";

export function notificationStartAt(
  raw = process.env.WHATSAPP_NOTIFICATIONS_START_AT || "",
): Date | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(raw)) return null;
  const value = new Date(raw);
  return Number.isFinite(value.getTime()) ? value : null;
}

export function timelineNotificationConfig(kind: TimelineNotificationKind) {
  const base = whatsappConfig();
  const general = kind === "general_post";
  const template = ((general ? process.env.WHATSAPP_POST_TEMPLATE : process.env.WHATSAPP_UPDATE_TEMPLATE) || "").trim();
  const language = (general ? process.env.WHATSAPP_POST_TEMPLATE_LANGUAGE : process.env.WHATSAPP_UPDATE_TEMPLATE_LANGUAGE) || "en_US";
  const approved = (general ? process.env.WHATSAPP_POST_TEMPLATE_APPROVED : process.env.WHATSAPP_UPDATE_TEMPLATE_APPROVED) === "true";
  const cutoff = general ? process.env.WHATSAPP_POST_NOTIFICATIONS_START_AT : process.env.WHATSAPP_UPDATE_NOTIFICATIONS_START_AT;
  const startAt = cutoff === undefined ? notificationStartAt() : notificationStartAt(cutoff);
  const ready = Boolean(process.env.WHATSAPP_TIMELINE_DELIVERY_ENABLED === "true" && approved && startAt &&
    base.token && /^\d+$/.test(base.phoneNumberId) && /^v\d+\.0$/.test(base.version) && base.origin &&
    /^[a-z0-9_]+$/.test(template || "") && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language));
  return { token: base.token, phoneNumberId: base.phoneNumberId, version: base.version,
    origin: base.origin, template: template || "", language, startAt, ready };
}
