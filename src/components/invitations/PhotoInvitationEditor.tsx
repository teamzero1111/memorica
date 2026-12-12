"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, ImagePlus, Monitor, Smartphone, Trash2, X } from "lucide-react";
import type { EventSetup } from "@/lib/event-setup";
import type { WeddingDTO } from "@/lib/types";

export default function PhotoInvitationEditor({ wedding, setup, onChange, onFiles, busy }: {
  wedding: WeddingDTO; setup: EventSetup; onChange: (setup: EventSetup) => void; onFiles: (files: File[]) => void; busy: boolean;
}) {
  const [preview, setPreview] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [replay, setReplay] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const model = { eventTitle:wedding.eventTitle, date:wedding.date, endDate:wedding.endDate, venue:wedding.venue, setup, selectedInvitationKey:"overall" };
  const latest = useRef(model); latest.current = model;
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && event.data?.type === "memorica-preview-ready") {
        frame.current?.contentWindow?.postMessage({type:"memorica-photo-preview",model:latest.current},window.location.origin);
      }
    }
    window.addEventListener("message",receive);
    return () => window.removeEventListener("message",receive);
  }, []);
  useEffect(() => { if (preview) modal.current?.showModal(); }, [preview]);
  function closePreview() { modal.current?.close(); setPreview(false); previewButton.current?.focus(); }
  function move(index: number, to: number) {
    if (to < 0 || to >= setup.photos.length) return;
    const photos = [...setup.photos]; const [photo] = photos.splice(index,1); photos.splice(to,0,photo);
    onChange({...setup,photos});
  }
  return <section className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 sm:p-5" aria-label="Create a photo invitation">
    <div><h3 className="font-serif text-xl text-emerald-950">Your photos. Your story.</h3><p className="mt-2 text-sm leading-relaxed text-stone-600">Add up to 8 photos. The first is your cover; Memorica uses your saved couple names, family details, dates, venue and ceremonies. No separate invitation file is needed.</p></div>
    <label className={`flex min-h-24 cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed border-emerald-300 bg-white p-4 text-sm font-semibold text-emerald-900 ${busy ? "opacity-50" : ""}`}>
      <ImagePlus size={23}/><span>{busy ? "Preparing and uploading photos…" : "Add invitation photos"}<small className="mt-1 block font-normal text-stone-500">JPG, PNG or WebP · prepared for mobile before upload</small></span>
      <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple disabled={busy || setup.photos.length >= 8} className="sr-only" onChange={event => { const files=Array.from(event.target.files || []); event.target.value=""; onFiles(files); }}/>
    </label>
    {setup.photos.length > 0 && <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{setup.photos.map((photo,index) => <div key={photo.id} className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        <img src={`/api/media/${photo.id}`} alt={`Invitation photo ${index+1}`} className="aspect-[4/5] w-full bg-stone-100 object-contain"/>
        <div className="space-y-1 p-2"><p className="text-xs font-semibold text-emerald-900">{index === 0 ? "Cover photo" : `Photo ${index+1}`}</p>
          {index > 0 && <button type="button" disabled={busy} onClick={() => move(index,0)} className="min-h-11 text-xs font-semibold text-emerald-800 underline">Use as cover</button>}
          <div className="flex flex-wrap gap-1"><button type="button" aria-label={`Move photo ${index+1} earlier`} disabled={busy || index===0} onClick={() => move(index,index-1)} className="min-h-11 min-w-11 rounded-lg border disabled:opacity-30"><ArrowLeft size={15} className="mx-auto"/></button><button type="button" aria-label={`Move photo ${index+1} later`} disabled={busy || index===setup.photos.length-1} onClick={() => move(index,index+1)} className="min-h-11 min-w-11 rounded-lg border disabled:opacity-30"><ArrowRight size={15} className="mx-auto"/></button><button type="button" aria-label={`Remove photo ${index+1}`} disabled={busy} onClick={() => onChange({...setup,photos:setup.photos.filter(item => item.id!==photo.id)})} className="min-h-11 min-w-11 rounded-lg border text-red-700"><Trash2 size={15} className="mx-auto"/></button></div>
        </div>
      </div>)}</div>
      <label className="block text-sm font-medium">Photo framing<select value={setup.photoFit || "contain"} disabled={busy} onChange={event => onChange({...setup,photoFit:event.target.value as "contain"|"cover"})} className="mt-2 w-full rounded-xl border bg-white p-3"><option value="contain">Show the full photo</option><option value="cover">Fill the frame (edges may be cropped)</option></select></label>
    </>}
    <button ref={previewButton} type="button" disabled={busy} onClick={() => setPreview(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><Eye size={18}/>Preview guest invitation</button>
    <p className="text-xs leading-relaxed text-stone-500">Preview uses the current form details. Save your invitation changes to update the links guests receive. Previewing does not send messages or record guest opens.</p>
    {preview && <dialog ref={modal} onCancel={closePreview} onClick={event => {if(event.target===event.currentTarget)closePreview();}} aria-label="Guest invitation preview" className="fixed inset-0 m-auto max-h-[98dvh] w-[min(1100px,100vw)] max-w-none overflow-hidden rounded-2xl border-0 bg-stone-100 p-0 backdrop:bg-stone-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white p-3"><span className="text-sm font-semibold">Guest preview · unsaved changes</span><div className="flex items-center gap-2"><button type="button" aria-pressed={!desktop} onClick={() => setDesktop(false)} className="min-h-11 rounded-lg border p-2" aria-label="Mobile preview"><Smartphone size={18}/></button><button type="button" aria-pressed={desktop} onClick={() => setDesktop(true)} className="min-h-11 rounded-lg border p-2" aria-label="Desktop preview"><Monitor size={18}/></button><button type="button" onClick={() => setReplay(value => value+1)} className="min-h-11 rounded-lg border px-3 text-sm">Replay</button><button type="button" onClick={closePreview} aria-label="Close preview" className="min-h-11 rounded-lg border p-2"><X size={20}/></button></div></div>
      <div className="flex justify-center overflow-auto p-2"><iframe key={replay} ref={frame} src="/preview/photo-invitation" title="Invitation as an unsigned guest" className="h-[min(780px,79dvh)] max-w-full rounded-xl border bg-white" style={{width:desktop?1000:390}}/></div>
    </dialog>}
  </section>;
}
