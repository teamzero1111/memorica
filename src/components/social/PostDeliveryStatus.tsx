"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, RefreshCw, X } from "lucide-react";
import { DELIVERY_LABELS, deliveryIsActive, type PostDeliverySummary } from "@/lib/notification-status";
type Recipient={id:string;name:string;lastFour:string;status:string;error:string|null;updatedAt:string};
export default function PostDeliveryStatus({eventId,postId,initial}:{eventId:string;postId:string;initial?:PostDeliverySummary}) {
  const [summary,setSummary]=useState(initial),[recipients,setRecipients]=useState<Recipient[]>([]),[cursor,setCursor]=useState<string|null>(null);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null),section=useRef<HTMLDivElement>(null),visible=useRef(true),mounted=useRef(true),working=useRef(false),sequence=useRef(0);
  const summaryRef=useRef(summary);summaryRef.current=summary;
  const openRef=useRef(open);openRef.current=open;
  useEffect(()=>{setSummary(initial);},[initial]);
  const load=useCallback(async(after?:string)=>{
    if(working.current) return;working.current=true;setBusy(true);const request=++sequence.current;
    try{
      const res=await fetch(`/api/weddings/${eventId}/posts/${postId}/notifications${after?`?cursor=${encodeURIComponent(after)}`:""}`,{cache:"no-store",credentials:"same-origin"});
      const data=await res.json();if(!res.ok)throw Error(data.error || "Could not refresh delivery status.");
      if(!mounted.current || request!==sequence.current)return;
      setSummary(data.summary);setRecipients(previous=>after?[...previous,...data.recipients.filter((r:Recipient)=>!previous.some(p=>p.id===r.id))]:data.recipients);setCursor(data.nextCursor);setError("");
    }catch(err){if(mounted.current)setError(err instanceof Error?err.message:"Could not refresh delivery status.");}
    finally{working.current=false;if(mounted.current)setBusy(false);}
  },[eventId,postId]);
  useEffect(()=>{
    mounted.current=true;
    const observer=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(entries=>{visible.current=entries[0]?.isIntersecting ?? false;}):null;
    if(section.current)observer?.observe(section.current);
    const timer=setInterval(()=>{
      const value=summaryRef.current;
      if(!document.hidden && !openRef.current && visible.current && value && deliveryIsActive(value) && value.updatedAt && Date.now()-Date.parse(value.updatedAt)<10*60_000)void load();
    },10000);
    return()=>{mounted.current=false;sequence.current++;clearInterval(timer);observer?.disconnect();};
  },[load]);
  useEffect(()=>{
    if(open){dialog.current?.showModal();void load();}else dialog.current?.close();
  },[open,load]);
  const c=summary?.counts;
  return <div ref={section} className="rounded-xl border border-emerald-100 bg-emerald-50/40 px-3 py-2">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="min-w-0 text-xs text-stone-600" aria-live="polite">
        <span className="mr-2 inline-flex items-center gap-1 font-semibold text-emerald-900"><MessageCircle size={13}/>WhatsApp</span>
        {!summary?.total ? "No notifications recorded" : <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
          {!!c?.delivered && <span className="font-semibold text-emerald-800">Delivered {c.delivered}</span>}
          {!!c?.failed && <span className="font-semibold text-red-800">Failed {c.failed}</span>}
          {!!c?.queued && <span>{summary.configurationReady?"Queued":"Waiting for setup"} {c.queued}</span>}
          {!!c?.sending && <span>Sending {c.sending}</span>}
          {!!c?.accepted && <span>Accepted {c.accepted} · delivery pending</span>}
          {!!c?.sent && <span>Sent {c.sent} · delivery pending</span>}
          {!!c?.unconfirmed && <span className="text-amber-900">Unconfirmed {c.unconfirmed}</span>}
          {!!c?.cancelled && <span>Not sent {c.cancelled}</span>}
          {!!c?.unknown && <span>Status unavailable {c.unknown}</span>}
        </span>}
      </div>
      {!!summary?.total && <button type="button" onClick={()=>setOpen(true)} className="min-h-11 shrink-0 text-xs font-semibold text-emerald-800 underline">View delivery</button>}
    </div>
    {error && !open && <p role="status" className="text-xs text-amber-900">Could not refresh. Showing the last known status.</p>}
    <dialog ref={dialog} onCancel={()=>setOpen(false)} onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}} className="delivery-dialog m-auto w-[calc(100%-24px)] max-w-lg rounded-2xl border border-stone-200 bg-white p-0 text-stone-900 shadow-xl backdrop:bg-stone-950/40" aria-label="WhatsApp delivery details">
      <div className="max-h-[85dvh] overflow-auto p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><h3 className="font-serif text-xl">WhatsApp delivery</h3><button type="button" aria-label="Close delivery details" onClick={()=>setOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-stone-100"><X size={20}/></button></div>
        <p className="mt-1 text-xs text-stone-600">{summary?.total || 0} notification(s). Accepted or sent does not confirm delivery. Recipient numbers are masked here.</p>
        {!!summary?.counts.queued && !summary.configurationReady && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">These notifications are saved, but WhatsApp sending is not enabled for this post type. The post is still visible in the feed.</p>}
        <button type="button" disabled={busy} onClick={()=>void load()} className="my-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-emerald-800 disabled:opacity-50"><RefreshCw size={15} className={busy?"animate-spin":""}/>{busy?"Refreshing…":"Refresh status"}</button>
        {error && <p role="alert" className="mb-3 text-sm text-red-800">{error}</p>}
        <div className="space-y-2">{recipients.map(r=><article key={r.id} className="rounded-xl border border-stone-200 p-3"><div className="flex flex-wrap justify-between gap-2"><span className="break-words font-semibold">{r.name}</span><span className={`text-sm ${r.status==="failed"?"text-red-800":"text-emerald-900"}`}>{DELIVERY_LABELS[r.status] || "Status unavailable"}</span></div><p className="text-xs text-stone-500">Number ending {r.lastFour || "—"}</p>{r.error && <p className="mt-2 text-xs text-stone-700">{r.error}</p>}<p className="mt-1 text-[11px] text-stone-500">Updated {new Date(r.updatedAt).toLocaleString("en-IN")}</p></article>)}</div>
        {!busy && !recipients.length && <p className="py-4 text-sm text-stone-500">No notification records for this post.</p>}
        {cursor && <button type="button" disabled={busy} onClick={()=>void load(cursor)} className="mt-3 min-h-11 w-full rounded-xl border text-sm font-semibold">Load more recipients</button>}
        <p className="mt-3 text-xs text-stone-500">This screen never resends messages. Delivery failures do not change guest access or RSVP.</p>
      </div>
    </dialog>
  </div>;
}
