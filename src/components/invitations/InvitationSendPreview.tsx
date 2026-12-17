"use client";

import { invitationOptions } from "@/lib/event-setup";
import type { InvitationLibraryItemDTO, WeddingDTO } from "@/lib/types";
import { MediaPreview } from "@/components/EventSetupForm";
import InvitationPreview from "./InvitationPreview";

export default function InvitationSendPreview({ wedding, invitationKey, disabled = false, libraryItems = null }: {
  wedding: WeddingDTO; invitationKey: string; disabled?: boolean; libraryItems?: InvitationLibraryItemDTO[] | null;
}) {
  const libraryChoice = libraryItems?.find(item => item.linkKey === invitationKey || item.id === invitationKey);
  const legacyChoice = invitationOptions(wedding).find(item => item.key === invitationKey);
  const choice = libraryChoice
    ? {
        key: libraryChoice.linkKey,
        title: libraryChoice.publicTitle || wedding.eventTitle,
        card: libraryChoice.asset,
        target: libraryChoice.target,
      }
    : legacyChoice
    ? {
        ...legacyChoice,
        target: legacyChoice.key === "overall" ? "overall" : legacyChoice.key,
      }
    : null;
  if (!choice) return null;
  const photoDesign = wedding.setup.invitationDesign === "photo-envelope";
  const isImage = choice.card.mime.startsWith("image/");
  const isVideo = choice.card.mime.startsWith("video/");
  const photoCount = new Set([...wedding.setup.photos.map(photo => photo.id), ...(isImage ? [choice.card.id] : [])]).size;
  return <section aria-label="Invitation review" className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 sm:p-4">
    {isVideo ? <div className="space-y-2"><p className="text-sm font-semibold text-emerald-950">Video invitation</p><MediaPreview asset={choice.card}/><p className="text-xs text-stone-600">Guests see this video after opening the seal. Sound is available with a tap.</p></div> : photoDesign ? <div className="flex items-center gap-3">
      {isImage && <img src={`/api/media/${choice.card.id}`} alt="Cover photo only" className="h-24 w-20 shrink-0 rounded-lg bg-white object-contain"/>}
      <div className="min-w-0"><p className="text-sm font-semibold text-emerald-950">Interactive envelope invitation</p><p className="mt-1 break-words text-sm text-stone-700">{choice.title}</p><p className="mt-1 text-xs text-stone-600">{photoCount} photo{photoCount === 1 ? "" : "s"} · event details · RSVP</p><p className="mt-1 text-xs text-stone-500">This thumbnail shows the cover only.</p></div>
    </div> : <MediaPreview asset={choice.card}/>}
    <InvitationPreview disabled={disabled} event={{eventTitle:wedding.eventTitle,eventType:wedding.eventType,date:wedding.date,endDate:wedding.endDate,venue:wedding.venue,description:wedding.description,setup:wedding.setup,selectedInvitationKey:choice.key,selectedInvitationTarget:choice.target,previewCard:libraryChoice ? libraryChoice.asset : null,previewTitle:libraryChoice ? libraryChoice.publicTitle : null}}/>
    <p className="text-xs leading-relaxed text-stone-600">WhatsApp sends the approved message with each guest’s personal link. {isVideo ? "Opening that link shows the envelope and your invitation video." : photoDesign ? "Opening that link shows the envelope, photos and invitation details." : "Opening that link shows the selected invitation and event details."} The preview does not send a message.</p>
  </section>;
}
