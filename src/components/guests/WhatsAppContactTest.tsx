"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, MessageCircle, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import CountryPhoneInput from "@/components/CountryPhoneInput";

type TestState = {
  expiresAt: string;
  linked: boolean;
  contacts: { name: string; phone: string }[];
  messagesReceived: number;
  skipped: number;
  unsupported: boolean;
};

export default function WhatsAppContactTest({ eventId, title }: { eventId: string; title: string }) {
  const endpoint = `/api/weddings/${encodeURIComponent(eventId)}/whatsapp/contact-test`;
  const [test, setTest] = useState<TestState | null>(null);
  const [phone, setPhone] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: "no-store", credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not check the test.");
      setTest(data.test);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not check the test."); }
    finally { setLoading(false); }
  }, [endpoint]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!test) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 5000);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [Boolean(test), refresh]);

  async function start() {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not start the test.");
      setWhatsappUrl(data.whatsappUrl);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start the test."); }
    finally { setBusy(false); }
  }

  async function finish() {
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Could not delete the test."); }
      setTest(null); setWhatsappUrl(""); setPhone(""); setNotice("Test finished. The staged contacts have been deleted.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete the test."); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-xl space-y-5 px-4 py-6 pb-28 sm:py-10">
    <Link href={`/host/weddings/${eventId}`} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-emerald-800">← Back to event</Link>
    <header className="space-y-3 rounded-3xl border border-emerald-200 bg-emerald-50 p-6">
      <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-800"><Smartphone size={16} /> Small real-device test</span>
      <h1 className="font-serif text-3xl font-bold">Bring two contacts from your iPhone</h1>
      <p className="break-words text-sm font-semibold text-emerald-900">{title}</p>
      <p className="text-sm leading-relaxed text-stone-700">Send sample contact cards to Memorica on WhatsApp, then check them here. This test doesn’t add guests or send invitations.</p>
    </header>
    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</p>}
    {loading ? <p role="status">Checking test receiver…</p> : !test ? <section className="space-y-5 rounded-3xl border border-stone-200 bg-white p-5 sm:p-6">
      <h2 className="font-serif text-xl font-bold">1. Start your private test</h2>
      <p className="text-sm text-stone-600">Enter the WhatsApp number used on your iPhone. We’ll accept test contacts only from that number for 20 minutes.</p>
      <CountryPhoneInput value={phone} onChange={setPhone} label="Your iPhone’s WhatsApp number" required disabled={busy} />
      <button type="button" className="min-h-[48px] w-full rounded-2xl bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50" disabled={busy || !phone} onClick={() => void start()}>{busy ? "Starting…" : "Create test link"}</button>
    </section> : <>
      <section className="space-y-5 rounded-3xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">{test.linked ? <Check size={18} /> : "1"}</span><div><h2 className="font-serif text-xl font-bold">{test.linked ? "iPhone connected for this test" : "Send the test code"}</h2><p className="mt-1 text-sm text-stone-600">{test.linked ? "The code arrived from your expected WhatsApp number." : "Open WhatsApp below and tap Send on the prefilled message. Wait until this page confirms the code."}</p></div></div>
        {!test.linked && (whatsappUrl ? <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-center font-semibold text-white hover:bg-emerald-800"><MessageCircle size={19} /> Open WhatsApp & send code</a> : <p className="text-sm text-amber-800">If you haven’t sent the code and the link is lost after refreshing, finish this test below and start again.</p>)}
        <div className="border-t border-stone-200 pt-4"><h2 className="font-serif text-xl font-bold">2. Share two sample contacts</h2><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-stone-700"><li>In the same chat with Memorica (+91 81236 43132), tap <strong>+ → Contact</strong>.</li><li>Select two sample contacts, then tap <strong>Next</strong>.</li><li>Keep only their names and mobile numbers. Deselect other details, then tap <strong>Send</strong>.</li><li>Return here to review what arrived.</li></ol></div>
        <p className="text-xs leading-relaxed text-stone-500">Use contacts you’re comfortable sharing. We keep only names and valid phone numbers, up to five numbers. No emails, addresses, birthdays or photos are retained.</p>
      </section>
      <section className="space-y-4 rounded-3xl border border-emerald-200 bg-white p-5 sm:p-6" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-serif text-xl font-bold">Received for review · {test.contacts.length}</h2><button type="button" onClick={() => void refresh()} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-emerald-800"><RefreshCw size={16} /> Refresh</button></div>
        {!test.contacts.length ? <p className="text-sm text-stone-600">{test.linked ? "Waiting for your contact cards…" : "Waiting for the test code first…"}</p> : <><p className="text-sm font-semibold text-emerald-800">Contact cards received from WhatsApp. Please check these against what you selected on your iPhone.</p><ul className="divide-y divide-stone-100">{test.contacts.map(contact => <li key={contact.phone} className="py-3"><p className="break-words font-semibold">{contact.name}</p><p className="text-sm tabular-nums text-stone-600">{contact.phone}</p></li>)}</ul></>}
        {test.skipped > 0 && <p className="text-sm text-amber-800">{test.skipped} duplicate, invalid or over-limit entry/entries skipped.</p>}
        {test.unsupported && <p role="status" className="text-sm text-amber-800">A file or another message type arrived. This pilot reads native WhatsApp contact cards only. Please use + → Contact, rather than attaching a file.</p>}
        <p className="text-xs text-stone-500">Test expires at {new Date(test.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Status refreshes while this page is open.</p>
      </section>
      <button type="button" disabled={busy} onClick={() => void finish()} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 py-3 font-semibold text-stone-700"><Trash2 size={17} /> {busy ? "Deleting…" : "Finish test & delete received contacts"}</button>
    </>}
  </div>;
}
