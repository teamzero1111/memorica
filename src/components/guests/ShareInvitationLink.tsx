"use client";

import { useEffect, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { invitationShareUrl, invitationWhatsAppUrl } from "@/lib/invitation-sharing";
import type { InvitationLibraryItemDTO, WeddingDTO } from "@/lib/types";

type ShareCard = Pick<InvitationLibraryItemDTO, "id" | "name" | "linkKey">;

export default function ShareInvitationLink({ wedding, compact = false }: { wedding: WeddingDTO; compact?: boolean }) {
  const [cards, setCards] = useState<ShareCard[] | null>(null);
  const [origin, setOrigin] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setOrigin(window.location.origin);
    const controller = new AbortController();
    setCards(null);
    setError("");
    async function loadCards() {
      try {
        const response = await fetch(`/api/weddings/${wedding.id}/invitations`, {
          cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load invitation cards.");
        const { items } = await response.json() as { items: InvitationLibraryItemDTO[] };
        if (!controller.signal.aborted) {
          setCards(items.length ? items : [{ id: "overall", name: "Event invitation", linkKey: "overall" }]);
        }
      } catch {
        if (!controller.signal.aborted) setError("Could not load invitation cards.");
      }
    }
    void loadCards();
    return () => controller.abort();
  }, [wedding.id, attempt]);

  async function copyLink(card: ShareCard, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(card.id);
      setNotice(`Copied the link for ${card.name}.`);
    } catch {
      setNotice(`Could not copy the link for ${card.name}. Open the card link to copy its address.`);
    }
  }

  return (
    <section aria-labelledby="share-invitation-heading"
      className={`space-y-3 rounded-2xl border border-emerald-200 bg-[#f2faf6] shadow-sm ${compact ? "p-3 sm:p-4" : "p-5"}`}>
      <h2 id="share-invitation-heading" className="font-serif text-lg font-bold text-stone-900">Share invitations</h2>
      {!cards && !error && <p role="status" className="text-sm text-stone-600">Loading invitation cards…</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error} <button type="button"
        className="min-h-11 px-2 font-semibold underline" onClick={() => setAttempt(current => current + 1)}>Retry</button></p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {origin && cards?.map(card => {
          const url = invitationShareUrl(origin, wedding.slug, card.linkKey);
          return (
            <div key={card.id} role="group" aria-label={card.name} className="min-w-0 rounded-xl border border-emerald-100 bg-white p-3">
              <a href={url} target="_blank" rel="noopener noreferrer" className="block break-words font-semibold text-stone-900 hover:underline">
                {card.name}
              </a>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyLink(card, url)}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-emerald-300 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
                  {copiedId === card.id ? <Check size={16} /> : <Copy size={16} />}
                  {copiedId === card.id ? "Link copied" : "Copy link"}
                </button>
                <a href={invitationWhatsAppUrl(wedding.eventTitle, url)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800">
                  <MessageCircle size={16} /> WhatsApp
                </a>
              </div>
            </div>
          );
        })}
      </div>
      {notice && <p role="status" className="text-xs text-stone-700">{notice}</p>}
    </section>
  );
}
