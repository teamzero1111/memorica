"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { WeddingDTO } from "@/lib/types";

export default function ShareInvitationLink({ wedding, compact = false }: { wedding: WeddingDTO; compact?: boolean }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState<"success" | "error">("success");

  useEffect(() => {
    setUrl(new URL(`/invite/${wedding.slug}`, window.location.origin).toString());
  }, [wedding.slug]);

  function invitationUrl() {
    return url || new URL(`/invite/${wedding.slug}`, window.location.origin).toString();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(invitationUrl());
      setCopied(true);
      setNoticeType("success");
      setNotice("Invitation link copied. Paste it wherever you want to share the card.");
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setNoticeType("error");
      setNotice("Your browser blocked copying. Open the invitation link and copy the address instead.");
    }
  }

  const whatsappUrl = url ? `https://wa.me/?text=${encodeURIComponent(`You're invited to ${wedding.eventTitle}. View the invitation and RSVP: ${url}`)}` : undefined;

  return (
    <section
      aria-labelledby="share-invitation-heading"
      className={`rounded-2xl border border-emerald-200 bg-[#f2faf6] shadow-sm ${compact ? "p-3 sm:p-4 space-y-2" : "p-5 space-y-4"}`}
    >
      <div className="flex items-start gap-3">
        <div className={`${compact ? "hidden" : "flex"} h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white`}>
          <Share2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h2 id="share-invitation-heading" className="font-serif text-lg font-bold text-stone-900">
            Share your invitation
          </h2>
          <p className="mt-0.5 text-xs text-stone-600">
            {compact ? "Share your event link with family and friends." : "Copy the invitation link or send it on WhatsApp. Guests open the card and RSVP from their phone."}
          </p>
        </div>
      </div>

      {url && !compact && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="block truncate rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-600 underline" title={url}>
          {url}
        </a>
      )}

      <div className={`flex gap-2 ${compact ? "flex-row" : "flex-col sm:flex-row"}`}>
        <button
          type="button"
          disabled={!url}
          onClick={() => { void copyLink(); }}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Link copied" : "Copy link"}
        </button>
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!url}
          onClick={event => {
            if (!url) { event.preventDefault(); return; }
            setNoticeType("success");
            setNotice("Continue in WhatsApp to choose your chats and send the invitation. Delivery is not tracked here.");
          }}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
        >
          <Share2 className="h-4 w-4" />
          {compact ? "WhatsApp" : "Share via WhatsApp"}
        </a>
      </div>

      {notice && (
        <p
          role={noticeType === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`rounded-xl border p-3 text-xs ${noticeType === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}
        >
          {notice}
        </p>
      )}
    </section>
  );
}
