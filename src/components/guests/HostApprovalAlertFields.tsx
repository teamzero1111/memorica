"use client";

import CountryPhoneInput from "@/components/CountryPhoneInput";
import type { HostApprovalSettings } from "@/lib/host-approval-settings";

export default function HostApprovalAlertFields({ value, onChange, disabled, forNewEvent = false }: {
  value: HostApprovalSettings;
  onChange: (value: HostApprovalSettings) => void;
  disabled?: boolean;
  forNewEvent?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 sm:p-4">
      <legend className="px-1.5 text-sm font-semibold text-emerald-950">Guest approval alerts</legend>
      <CountryPhoneInput
        label="Your WhatsApp number"
        value={value.phone}
        required={!forNewEvent && value.optedIn}
        disabled={disabled}
        onChange={phone => onChange({ phone, optedIn: forNewEvent && value.optedIn })}
      />
      <label className="flex min-h-11 items-start gap-3 rounded-xl border border-emerald-100 bg-white px-3 py-2.5 text-sm font-semibold text-stone-800">
        <input type="checkbox" checked={value.optedIn}
          onChange={event => onChange({ ...value, optedIn: event.target.checked })}
          className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700" />
        <span>
          Notify me on WhatsApp when guests need approval
          <span className="mt-1 block text-xs font-normal text-stone-600">
            {forNewEvent
              ? "Add your number to receive an alert when Yes RSVPs are waiting."
              : "Receive a batched alert when new Yes RSVPs are waiting for your review."}
          </span>
        </span>
      </label>
    </fieldset>
  );
}
