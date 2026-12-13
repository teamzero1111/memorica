"use client";

import React, { useEffect, useState } from "react";
import { Lock, MessageCircle } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import CountryPhoneInput from "@/components/CountryPhoneInput";
import { validPhone } from "@/lib/contact-validation";

export default function WhatsAppNumberGate() {
  const { user, invitedWeddings, refreshAuth, signOut } = useAuth();
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const needsNumber = Boolean(
    user && !user.whatsappPhone && invitedWeddings.length > 0
  );

  useEffect(() => {
    if (needsNumber && !phone && user?.phone) {
      setPhone(user.phone);
    }
    // Prefill once when the gate first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsNumber]);

  if (!needsNumber) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!validPhone(phone)) {
      setError("Enter a valid WhatsApp number with its country code.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/auth/session", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappPhone: phone }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not save your number. Please try again.");
      }
      await refreshAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your number. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add your WhatsApp number"
      className="sheet-overlay fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-stone-950/50 sm:p-4 backdrop-blur-sm"
    >
      <div className="sheet-panel relative w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-emerald-100 space-y-5">
        <div className="space-y-2">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <MessageCircle className="h-5 w-5" />
          </span>
          <h2 className="font-serif text-xl font-bold text-stone-900">
            Add your WhatsApp number
          </h2>
          <p className="text-sm text-stone-600 leading-relaxed">
            We&apos;ll use this number across all your celebrations to send RSVP
            confirmations and host updates on WhatsApp. You can update it anytime
            from your invitations.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <CountryPhoneInput
            value={phone}
            onChange={setPhone}
            required
            label="WhatsApp number"
            disabled={submitting}
          />
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting || !validPhone(phone)}
            className="min-h-11 w-full rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-40"
          >
            {submitting ? "Saving..." : "Save & Continue"}
          </button>
        </form>

        <div className="flex items-center justify-between pt-1">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
            <Lock className="h-3 w-3" />
            Only hosts of your events can message you
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-[11px] font-semibold text-stone-500 underline hover:text-stone-700"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
