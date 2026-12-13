"use client";
import { ArrowLeft, ArrowRight, ImagePlus, Trash2 } from "lucide-react";
import type { EventSetup } from "@/lib/event-setup";
import type { WeddingDTO } from "@/lib/types";
import InvitationPreview from "./InvitationPreview";

export default function PhotoInvitationEditor({ wedding, setup, onChange, onFiles, busy }: {
  wedding: WeddingDTO; setup: EventSetup; onChange: (setup: EventSetup) => void; onFiles: (files: File[]) => void; busy: boolean;
}) {
  const photoDesign = setup.invitationDesign === "photo-envelope";
  function move(index: number, to: number) {
    if (to < 0 || to >= setup.photos.length) return;
    const photos = [...setup.photos]; const [photo] = photos.splice(index,1); photos.splice(to,0,photo);
    onChange({...setup,photos});
  }
  return <section className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 sm:p-5" aria-label="Couple Photos">
    <div><h3 className="font-serif text-xl text-emerald-950">Couple Photos</h3><p className="mt-2 text-sm leading-relaxed text-stone-600">Add up to 8 photos for the guest carousel. Reorder them to tell your story. {photoDesign && "The first photo is also your invitation cover."}</p></div>
    <label className={`flex min-h-24 cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed border-emerald-300 bg-white p-4 text-sm font-semibold text-emerald-900 ${busy ? "opacity-50" : ""}`}>
      <ImagePlus size={23}/><span>{busy ? "Preparing and uploading photos…" : "Add couple photos"}<small className="mt-1 block font-normal text-stone-500">JPG, PNG or WebP · prepared for mobile before upload</small></span>
      <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple disabled={busy || setup.photos.length >= 8} className="sr-only" onChange={event => { const files=Array.from(event.target.files || []); event.target.value=""; onFiles(files); }}/>
    </label>
    {setup.photos.length > 0 && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{setup.photos.map((photo,index) => <div key={photo.id} className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        <img src={`/api/media/${photo.id}`} alt={`Invitation photo ${index+1}`} className="aspect-[4/5] w-full bg-stone-100 object-contain"/>
        <div className="space-y-1 p-2"><p className="text-xs font-semibold text-emerald-900">{photoDesign && index === 0 ? "Cover photo" : `Photo ${index+1}`}</p>
          {photoDesign && index > 0 && <button type="button" disabled={busy} onClick={() => move(index,0)} className="min-h-11 text-xs font-semibold text-emerald-800 underline">Use as cover</button>}
          <div className="flex flex-wrap gap-1"><button type="button" aria-label={`Move photo ${index+1} earlier`} disabled={busy || index===0} onClick={() => move(index,index-1)} className="min-h-11 min-w-11 rounded-lg border disabled:opacity-30"><ArrowLeft size={15} className="mx-auto"/></button><button type="button" aria-label={`Move photo ${index+1} later`} disabled={busy || index===setup.photos.length-1} onClick={() => move(index,index+1)} className="min-h-11 min-w-11 rounded-lg border disabled:opacity-30"><ArrowRight size={15} className="mx-auto"/></button><button type="button" aria-label={`Remove photo ${index+1}`} disabled={busy} onClick={() => onChange({...setup,photos:setup.photos.filter(item => item.id!==photo.id)})} className="min-h-11 min-w-11 rounded-lg border text-red-700"><Trash2 size={15} className="mx-auto"/></button></div>
        </div>
      </div>)}</div>
      <label className="block text-sm font-medium">Photo framing<select value={setup.photoFit || "contain"} disabled={busy} onChange={event => onChange({...setup,photoFit:event.target.value as "contain"|"cover"})} className="mt-2 w-full rounded-xl border bg-white p-3"><option value="contain">Show the full photo</option><option value="cover">Fill the frame (edges may be cropped)</option></select></label>
    </>}
    <InvitationPreview draft label="Preview guest invitation" disabled={busy} event={{eventTitle:wedding.eventTitle,eventType:wedding.eventType,date:wedding.date,endDate:wedding.endDate,venue:wedding.venue,description:wedding.description,setup,selectedInvitationKey:"overall"}}/>
    <p className="text-xs leading-relaxed text-stone-500">Preview uses the current form details. Save your invitation changes to update the links guests receive. Previewing does not send messages or record guest opens.</p>
  </section>;
}
