"use client";
import { useState } from "react";
import { Copy, Share2 } from "lucide-react";

export default function ShareEventLink({slug,title}:{slug:string;title:string}) {
  const [notice,setNotice]=useState("");
  const link=()=>new URL(`/invite/${slug}`,window.location.origin).toString();
  return <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
    <h3 className="font-serif text-xl text-emerald-950">Share your invitation</h3>
    <p className="mt-1 text-sm text-stone-600">Share this event link with your guests. They can RSVP and request access to your Wedding Circle.</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link());setNotice("Event link copied. Share it in your chats or groups.");}catch{setNotice("Copying was unavailable. Use Share on WhatsApp instead.");}}} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 text-sm font-semibold text-emerald-900"><Copy size={16}/>Copy event link</button>
      <button type="button" onClick={()=>{const message=`You’re invited to ${title}. View the invitation and RSVP: ${link()}`;window.open(`https://wa.me/?text=${encodeURIComponent(message)}`,"_blank","noopener,noreferrer");setNotice("WhatsApp opened. Choose your chats and send the invitation. Delivery is not tracked here.");}} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white"><Share2 size={16}/>Share on WhatsApp</button>
    </div>{notice&&<p role="status" className="mt-3 text-sm text-emerald-800">{notice}</p>}
  </section>;
}
