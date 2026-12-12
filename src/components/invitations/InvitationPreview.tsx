"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, Monitor, Smartphone, X } from "lucide-react";
import type { PhotoInvitationModel } from "./PhotoInvitationDetails";

export default function InvitationPreview({ event, disabled = false, draft = false, label = "Preview full invitation" }: {
  event: PhotoInvitationModel; disabled?: boolean; draft?: boolean; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [replay, setReplay] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Pick public invitation fields explicitly. Never pass guest tokens, contact
  // details, membership or host account data into a preview frame.
  const model = { eventTitle:event.eventTitle, eventType:event.eventType, date:event.date, endDate:event.endDate, venue:event.venue, description:event.description, setup:event.setup, selectedInvitationKey:event.selectedInvitationKey || "overall" };
  const latest = useRef(model);
  latest.current = model;
  useEffect(() => {
    function receive(message: MessageEvent) {
      if (message.origin === window.location.origin && message.source === frame.current?.contentWindow && message.data?.type === "memorica-preview-ready") {
        frame.current?.contentWindow?.postMessage({ type:"memorica-photo-preview", model:latest.current }, window.location.origin);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  function close() { dialog.current?.close(); setOpen(false); trigger.current?.focus(); }
  return <>
    <button ref={trigger} type="button" disabled={disabled} onClick={() => setOpen(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><Eye size={18}/>{label}</button>
    {open && <dialog ref={dialog} onCancel={close} onClick={e => {if (e.target === e.currentTarget) close();}} aria-label="Guest invitation preview" className="fixed inset-0 m-auto max-h-[98dvh] w-[min(1100px,100vw)] max-w-none overflow-hidden rounded-2xl border-0 bg-stone-100 p-0 backdrop:bg-stone-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white p-3">
        <div className="min-w-0"><p className="text-sm font-semibold">Guest invitation preview</p><p className="text-xs text-stone-600">{draft ? "Current form details · not saved" : "Saved invitation · nothing will be sent"}</p></div>
        <div className="flex items-center gap-2">
          <button type="button" aria-pressed={!desktop} onClick={() => setDesktop(false)} className="min-h-11 min-w-11 rounded-lg border p-2" aria-label="Mobile preview"><Smartphone size={18}/></button>
          <button type="button" aria-pressed={desktop} onClick={() => setDesktop(true)} className="min-h-11 min-w-11 rounded-lg border p-2" aria-label="Desktop preview"><Monitor size={18}/></button>
          <button type="button" onClick={() => setReplay(value => value + 1)} className="min-h-11 rounded-lg border px-3 text-sm">Replay</button>
          <button type="button" onClick={close} aria-label="Close preview" className="min-h-11 min-w-11 rounded-lg border p-2"><X size={20}/></button>
        </div>
      </div>
      <div className="flex justify-center overflow-auto p-2"><iframe key={replay} ref={frame} src="/preview/photo-invitation" title="Invitation as an unsigned guest" className="h-[min(780px,75dvh)] max-w-full rounded-xl border bg-white" style={{width:desktop ? 1000 : 390}}/></div>
      <p className="bg-white px-3 py-2 text-center text-xs text-stone-600">Preview only. No invitation is sent, guest opening recorded or RSVP saved.</p>
    </dialog>}
  </>;
}
