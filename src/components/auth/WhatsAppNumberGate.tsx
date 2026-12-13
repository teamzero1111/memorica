"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import CountryPhoneInput from "@/components/CountryPhoneInput";
import { validPhone } from "@/lib/contact-validation";

export default function WhatsAppNumberGate({ forceOpen = false, onClose }: { forceOpen?: boolean; onClose?: () => void }) {
  const { user, refreshAuth, signOut } = useAuth();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const needsDetails = Boolean(user && (!user.name.trim() || !validPhone(user.whatsappPhone || "")));
  const show = Boolean(user && (needsDetails || forceOpen));
  useEffect(() => {
    if (show) {
      setName(user?.name || "");
      setPhone(user?.whatsappPhone || user?.phone || "");
      setOptIn(user?.whatsappUpdatesOptIn === true);
      dialog.current?.showModal();
    } else dialog.current?.close();
  }, [show, user?.id, user?.name, user?.whatsappPhone, user?.phone, user?.whatsappUpdatesOptIn]);
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !name.trim() || !validPhone(phone)) return;
    setSubmitting(true); setError("");
    try {
      const res = await fetch("/api/auth/session", {
        method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, whatsappPhone: phone, whatsappUpdatesOptIn: optIn }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save your details. Please try again.");
      await refreshAuth();
      onClose?.();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save your details."); }
    finally { setSubmitting(false); }
  }
  if (!show) return null;
  return <dialog ref={dialog} onCancel={e => { if (needsDetails) e.preventDefault(); else onClose?.(); }} aria-labelledby="guest-profile-heading" className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-3xl border border-emerald-100 bg-white p-5 shadow-2xl backdrop:bg-stone-950/50 sm:p-6">
    <MessageCircle className="mb-3 text-emerald-700" size={26}/>
    <h2 id="guest-profile-heading" className="font-serif text-2xl text-stone-900">{needsDetails ? "One last detail" : "Your contact details"}</h2>
    <p className="mt-2 text-sm text-stone-600">Add your name and WhatsApp number for the events you join. No OTP is needed.</p>
    <form onSubmit={handleSubmit} className="mt-5 space-y-4">
      <label className="block text-sm font-medium">Full name<input autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={120} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 p-3 text-base"/></label>
      <CountryPhoneInput value={phone} onChange={setPhone} required label="WhatsApp number" disabled={submitting}/>
      <p className="text-xs text-stone-500">Use a number with WhatsApp. This saves your contact details; it does not verify number ownership.</p>
      <label className="flex min-h-11 items-start gap-3 text-sm text-stone-600"><input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-emerald-700"/>I agree to receive RSVP confirmations and event updates from Memorica on WhatsApp. (Optional)</label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button disabled={submitting || !name.trim() || !validPhone(phone)} className="min-h-12 w-full rounded-xl bg-emerald-800 p-3 font-semibold text-white disabled:opacity-40">{submitting ? "Saving…" : "Save & continue"}</button>
    </form>
    {!needsDetails && <button type="button" onClick={onClose} className="mt-3 min-h-11 w-full text-sm text-stone-500 underline">Cancel</button>}
    <button type="button" onClick={() => void signOut()} className="mt-3 min-h-11 w-full text-sm text-stone-500 underline">Sign out</button>
  </dialog>;
}
