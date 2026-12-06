"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";

const STORAGE_KEY = "memorica-co-admin-invitation";
export default function CoAdminAcceptancePage() {
  const { user, loading, openAuthModal, refreshAuth, signOut } = useAuth();
  const router = useRouter();
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<{ eventTitle: string; inviterName: string; accepted: boolean; weddingId: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const supplied = new URLSearchParams(window.location.hash.slice(1)).get("token");
    try {
      if (supplied) sessionStorage.setItem(STORAGE_KEY, supplied);
      setToken(supplied || sessionStorage.getItem(STORAGE_KEY) || "");
      if (supplied) history.replaceState(null, "", window.location.pathname);
    } catch { setToken(supplied || ""); }
  }, []);
  useEffect(() => {
    if (!token || !user) return;
    const controller = new AbortController();
    setPreview(null); setError("");
    void fetch("/api/co-admin-invitations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "preview", token }), signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error); setPreview(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to open invitation."); });
    return () => controller.abort();
  }, [token, user?.id]);
  async function accept() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/co-admin-invitations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "accept", token }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* Navigation still works. */ }
      await refreshAuth(); router.replace(`/host/weddings/${data.weddingId}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to accept invitation."); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-lg px-4 py-10 sm:py-16">
    <section className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-8 space-y-5 shadow-sm">
      <ShieldCheck className="h-10 w-10 text-emerald-700" />
      <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Plan together on Memorica</p>
      <h1 className="font-serif text-3xl font-bold">You’re invited to be a co-admin</h1>
      <p className="text-sm text-stone-600">Help your family manage the guest list and send event invitations. Sign in with the Google account for the email that received this invitation.</p>
      {loading ? <p role="status">Checking sign-in…</p> : !user ? <button type="button" onClick={() => openAuthModal()} className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white">Continue with Google</button> : <>
        <p className="break-all text-sm text-stone-500">Signed in as {user.email}</p>
        {preview && <><div className="rounded-2xl bg-emerald-50 p-4"><h2 className="font-serif text-xl font-bold">{preview.eventTitle}</h2><p className="mt-1 text-sm text-stone-600">Invited by {preview.inviterName}</p></div>
          <button type="button" disabled={busy} onClick={() => void accept()} className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Accepting…" : preview.accepted ? "Open event" : "Accept co-admin invitation"}</button></>}
        <button type="button" onClick={() => void signOut()} className="min-h-11 text-sm font-semibold text-emerald-800 underline">Use a different Google account</button>
      </>}
      {!loading && !token && <p role="status" className="text-sm text-amber-900">Open the invitation link from your email to continue.</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <Link href="/" className="inline-flex min-h-11 items-center text-sm text-stone-600 underline">Return to dashboard</Link>
    </section>
  </main>;
}
