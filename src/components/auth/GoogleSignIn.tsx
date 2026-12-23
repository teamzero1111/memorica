"use client";

import Image from "next/image";

export function GoogleSignIn({ configured, loading, accountError, href, onRetry }: {
  configured: boolean | null;
  loading: boolean;
  accountError: string;
  href: string;
  onRetry: () => void;
}) {
  return <>
    {configured === true && (
      <a href={href} className="w-full min-h-12 flex items-center justify-center gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-800 shadow-sm hover:bg-stone-50">
        <Image src="/google-g.png" alt="" width={18} height={18} className="shrink-0 object-contain" />
        Continue with Google
      </a>
    )}
    {configured === true && (
      <a href={href + (href.includes("?") ? "&" : "?") + "chooseAccount=1"} className="flex min-h-11 items-center justify-center text-sm font-medium text-emerald-800 underline underline-offset-4">
        Choose a different Google account
      </a>
    )}
    {configured === false && (
      <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Google sign-in is being set up. Please try again once the organizer has completed the configuration.</p>
    )}
    {configured === null && loading && (
      <p role="status" className="text-sm text-stone-600">Checking sign-in…</p>
    )}
    {(accountError || (configured === null && !loading)) && (
      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-2">
        <p>{accountError || "We couldn’t check sign-in. Please try again."}</p>
        <button type="button" onClick={onRetry} disabled={loading} className="min-h-11 rounded-lg border border-amber-300 px-4 py-2 font-semibold disabled:opacity-50">
          {loading ? "Checking…" : "Try again"}
        </button>
      </div>
    )}
  </>;
}
