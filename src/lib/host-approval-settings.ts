import { normalizeWhatsAppPhone } from "./contact-validation";

export type HostApprovalSettings = { phone: string; optedIn: boolean };

type StoredSettings = {
  hostApprovalWhatsApp: string | null;
  hostApprovalOptedInAt: Date | null;
};

export function readHostApprovalSettings(row: StoredSettings): HostApprovalSettings {
  return { phone: row.hostApprovalWhatsApp ?? "", optedIn: Boolean(row.hostApprovalOptedInAt) };
}

export function hostApprovalSettingsUpdate(input: unknown, current?: StoredSettings) {
  if (!input || typeof input !== "object" || !("phone" in input) ||
      typeof input.phone !== "string" || !("optedIn" in input) || typeof input.optedIn !== "boolean") {
    throw new Error("Choose your WhatsApp number and whether to receive guest approval alerts.");
  }
  const phone = normalizeWhatsAppPhone(input.phone);
  if (!phone && (input.phone.trim() || input.optedIn)) {
    throw new Error("Enter a valid host WhatsApp number.");
  }
  const sameNumber = Boolean(current && current.hostApprovalWhatsApp === phone);
  return {
    hostApprovalWhatsApp: phone,
    hostApprovalOptedInAt: input.optedIn ? (sameNumber ? current?.hostApprovalOptedInAt : null) ?? new Date() : null,
  };
}
