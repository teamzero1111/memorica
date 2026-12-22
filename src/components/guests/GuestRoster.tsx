"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Search, Users } from "lucide-react";
import type { GuestRosterData } from "@/lib/guest-roster";
import { DELIVERY_LABELS } from "@/lib/notification-status";
type Guest=GuestRosterData["guests"][number];
type Filter="all"|"waiting"|"approved"|"yes"|"maybe"|"no"|"pending";
function waiting(g:Guest){return g.canReview && g.rsvpStatus==="yes" && g.accessStatus==="pending";}
function matches(g:Guest,filter:Filter){return filter==="all" || (filter==="waiting"?waiting(g):filter==="approved"?g.accessStatus==="approved" && g.rsvpStatus==="yes":g.rsvpStatus===filter);}
function accessLabel(g:Guest){return !g.linked?"Not joined":g.rsvpStatus!=="yes"?"Invitation only":g.accessStatus==="approved"?"Approved":g.accessStatus==="declined"?"Declined":g.accessStatus==="revoked"?"Access removed":"Awaiting approval";}
const filters: {key:Filter;label:string}[]=[{key:"all",label:"All"},{key:"waiting",label:"Awaiting approval"},{key:"approved",label:"Approved"},{key:"yes",label:"Yes"},{key:"maybe",label:"Maybe"},{key:"no",label:"No"},{key:"pending",label:"RSVP pending"}];
export default function GuestRoster({eventId,onChanged,initialFilter="all"}:{eventId:string;onChanged:()=>Promise<void>;initialFilter?:Filter}){
  const [data,setData]=useState<GuestRosterData|null>(null),[filter,setFilter]=useState<Filter>(initialFilter),[search,setSearch]=useState(""),[organizer,setOrganizer]=useState("all");
  const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [groupChoices,setGroupChoices]=useState<Record<string,string>>({});
  const [approvalIds, setApprovalIds] = useState<string[]>([]);
  const [approvalError, setApprovalError] = useState("");
  const approvalDialog = useRef<HTMLDialogElement>(null);
  const requestSequence=useRef(0);
  const load=useCallback(async()=>{
    const request=++requestSequence.current;
    try{const res=await fetch(`/api/weddings/${eventId}/roster`,{cache:"no-store",credentials:"same-origin"});const value=await res.json();if(!res.ok)throw Error(value.error || "Could not load guests.");if(request!==requestSequence.current)return;setData(value);setSelected(previous=>previous.filter(id=>value.guests.some((g:Guest)=>g.id===id && waiting(g) && !g.phoneConflict)));setError("");}
    catch(err){if(request===requestSequence.current)setError(err instanceof Error?err.message:"Could not load guests.");}finally{if(request===requestSequence.current)setLoading(false);}
  },[eventId]);
  useEffect(()=>{void load();const timer=setInterval(()=>{if(!document.hidden)void load();},15000);return()=>{requestSequence.current++;clearInterval(timer);};},[load]);
  useEffect(()=>{setFilter(initialFilter);setSelected([]);},[initialFilter]);
  const groups = data?.groups ?? [];
  function selectedGroup(guest: Guest) {
    const suggested = guest.accessStatus === "approved"
      ? guest.invitationGroupId ?? guest.rsvpInvitationCardId
      : guest.rsvpInvitationCardId ?? guest.invitationGroupId;
    return groupChoices[guest.id] ?? suggested ?? "";
  }
  const approvalGuests = data?.guests.filter(guest =>
    approvalIds.includes(guest.id) && guest.canReview && guest.rsvpStatus === "yes" && guest.accessStatus !== "approved"
  ) ?? [];
  const approvalReady = approvalGuests.length > 0 && approvalGuests.length === approvalIds.length &&
    approvalGuests.every(guest => !groups.length || groups.some(group => group.id === selectedGroup(guest)));

  function reviewApproval(ids: string[]) {
    setApprovalIds(ids);
    setApprovalError("");
    setGroupChoices(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !ids.includes(id))));
    approvalDialog.current?.showModal();
  }

  async function decide(decision:"approve"|"decline"|"revoke"|"assign_group",ids:string[]){
    if(busy || !ids.length)return;
    if(decision==="revoke" && !window.confirm("Remove this guest’s Wedding Circle access? Their saved RSVP will remain."))return;
    setBusy(true);setNotice("");setError("");setApprovalError("");
    const groupsByGuest = Object.fromEntries(data?.guests
      .filter(guest => ids.includes(guest.id) && selectedGroup(guest))
      .map(guest => [guest.id, selectedGroup(guest)]) ?? []);
    try{const res=await fetch(`/api/weddings/${eventId}/approvals`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({decision,guestIds:ids,groupsByGuest})});const value=await res.json();if(!res.ok)throw Error(value.error || "Could not save the decision.");if(decision==="approve")approvalDialog.current?.close();setSelected([]);setGroupChoices(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!ids.includes(id))));setNotice(decision==="assign_group"?"Invitation group saved.":decision==="approve"?`${ids.length} guest(s) approved. Eligible approval messages are processed separately.`:"Access decision saved. RSVP unchanged.");await load();await onChanged();}
    catch(err){
      const message = err instanceof Error ? err.message : "Could not save the decision.";
      if (decision === "approve") setApprovalError(message);
      else setError(message);
    }finally{setBusy(false);}
  }
  async function prepare(guestId:string){
    if(busy)return;setBusy(true);setError("");
    try{const res=await fetch(`/api/weddings/${eventId}/approvals`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"retry_notification",guestId})});const value=await res.json();if(!res.ok)throw Error(value.error || "Could not prepare the approval notification.");setNotice(value.retry?.status==="prepared"?"Approval notification prepared for the background sender. Nothing was resent.":value.retry?.status==="already_prepared"?"A notification record already exists. Nothing was changed or resent.":value.retry?.status==="no_longer_eligible"?"This guest no longer meets the notification rules.":"The notification could not be prepared. Try again later.");await load();}
    catch(err){setError(err instanceof Error?err.message:"Could not prepare the notification.");}finally{setBusy(false);}
  }
  const guests=data?.guests || [], query=search.trim().toLowerCase();
  const shown=guests.filter(g=>matches(g,filter) && (organizer==="all" || (g.organizerId || (g.linked?"joined":"earlier"))===organizer) && (!query || [g.name,g.email,g.phone].some(v=>v?.toLowerCase().includes(query))));
  const selectable=shown.filter(g=>waiting(g) && !g.phoneConflict).slice(0,100);
  const organizers=Array.from(new Map(guests.map(g=>[g.organizerId || (g.linked?"joined":"earlier"),g.organizerName])).entries());
  return <section className="rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5" aria-labelledby="guest-roster-heading">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="guest-roster-heading" className="flex items-center gap-2 font-serif text-xl"><Users size={20} className="text-emerald-700"/>Guests <span className="font-sans text-sm text-stone-500">{guests.length}</span></h2><button type="button" onClick={()=>void load()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-emerald-800"><RefreshCw size={15}/>Refresh</button></div>
    <p className="mb-3 text-xs text-stone-600">RSVP is the guest’s response. Approval opens their private Wedding Circle. WhatsApp status is separate.</p>
    <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Guest roster filters">{filters.map(f=><button key={f.key} type="button" aria-pressed={filter===f.key} onClick={()=>{setFilter(f.key);setSelected([]);}} className={`min-h-11 shrink-0 rounded-full border px-3 text-xs font-semibold ${filter===f.key?"border-emerald-800 bg-emerald-800 text-white":"border-stone-200 text-stone-600"}`}>{f.label} {guests.filter(g=>matches(g,f.key)).length}</button>)}</div>
    <div className="mb-4 grid gap-2 sm:grid-cols-2"><label className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 px-3"><Search size={16} className="shrink-0 text-stone-400"/><input type="search" aria-label="Search guests by name, email or mobile" placeholder="Search name, email or mobile" value={search} onChange={e=>{setSearch(e.target.value);setSelected([]);}} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none"/></label><select aria-label="Filter guests by organizer" value={organizer} onChange={e=>{setOrganizer(e.target.value);setSelected([]);}} className="min-h-11 min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base"><option value="all">All organizers</option>{organizers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>
    {error && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="mb-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    {!!selectable.length && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-2"><label className="flex min-h-11 items-center gap-2 px-1 text-xs"><input type="checkbox" checked={selectable.every(g=>selected.includes(g.id))} disabled={busy} onChange={e=>setSelected(e.target.checked?selectable.map(g=>g.id):[])} className="h-5 w-5 accent-emerald-700"/>Select waiting guests (up to 100)</label><button type="button" disabled={busy || !selected.length} onClick={()=>reviewApproval(selected)} className="min-h-11 rounded-xl bg-emerald-800 px-3 text-xs font-semibold text-white disabled:opacity-40">Approve selected ({selected.length})</button><button type="button" disabled={busy || !selected.length} onClick={()=>void decide("decline",selected)} className="min-h-11 rounded-xl border border-stone-300 px-3 text-xs disabled:opacity-40">Decline selected</button></div>}
    <div className="hidden lg:grid-cols-[minmax(110px,1.3fr)_minmax(110px,1.1fr)_minmax(130px,1.5fr)_minmax(95px,1fr)_minmax(70px,.75fr)_minmax(85px,.85fr)_minmax(105px,1fr)] gap-3 border-b px-3 pb-2 text-xs font-semibold text-stone-500 lg:grid"><span>Guest</span><span>Phone</span><span>Email</span><span>Joined via</span><span>RSVP</span><span>Wedding Circle</span><span>WhatsApp</span></div>
    {shown.map(g=><article key={g.id} className="border-b border-stone-100 py-4 last:border-b-0 lg:px-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(110px,1.3fr)_minmax(110px,1.1fr)_minmax(130px,1.5fr)_minmax(95px,1fr)_minmax(70px,.75fr)_minmax(85px,.85fr)_minmax(105px,1fr)] lg:items-start">
        <div className="col-span-2 flex min-w-0 gap-2 lg:col-span-1">{waiting(g) && <input type="checkbox" aria-label={`Select ${g.name}`} checked={selected.includes(g.id)} disabled={busy || g.phoneConflict || (!selected.includes(g.id) && selected.length>=100)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,g.id]:prev.filter(id=>id!==g.id))} className="mt-1 h-5 w-5 shrink-0 accent-emerald-700"/>}<div className="min-w-0"><p className="break-words font-semibold text-stone-900">{g.name}</p></div></div>
        <div className="min-w-0 text-sm text-stone-700"><span className="block text-xs text-stone-500 lg:hidden">Phone</span><span className="break-words">{g.phone || "—"}</span></div>
        <div className="min-w-0 text-sm text-stone-700"><span className="block text-xs text-stone-500 lg:hidden">Email</span><span className="break-all">{g.email || "—"}</span></div>
        <div className="min-w-0 break-words text-sm text-stone-700"><span className="block text-xs text-stone-500 lg:hidden">Joined via</span>{g.rsvpInvitationName ? `${g.rsvpInvitationName} invitation` : g.organizerId ? `Added by ${g.organizerName}` : g.organizerName}</div>
        <p className="text-sm"><span className="mr-2 text-xs text-stone-500 lg:hidden">RSVP</span><span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold capitalize">{g.rsvpStatus==="pending"?"Not answered":g.rsvpStatus}</span>{g.arrival && <span className="mt-2 block text-xs text-stone-500">Arrives {new Date(g.arrival).toLocaleDateString("en-IN")}</span>}</p>
        <p className="text-xs"><span className="mr-2 text-stone-500 lg:hidden">Wedding Circle</span><span className={g.accessStatus==="approved" && g.rsvpStatus==="yes"?"font-semibold text-emerald-800":"text-stone-700"}>{accessLabel(g)}</span></p>
        <div className="text-xs text-stone-600"><span className="mr-2 text-stone-500 lg:hidden">WhatsApp</span>{g.message?<><span>{g.message.kind==="approval"?"Approval message":"Invitation"} · <strong>{DELIVERY_LABELS[g.message.status] || "Status unavailable"}</strong></span>{g.message.error && <p className="mt-1 text-red-800">{g.message.error}</p>}</>:<span>No message recorded</span>}</div>
      </div>
      {g.phoneConflict && <p className="mt-2 text-xs text-amber-900">Another guest account has this number. Check with the guest before approving.</p>}
      {g.canReview && g.rsvpStatus === "yes" && g.accessStatus === "approved" && groups.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block min-w-40 text-xs font-semibold text-stone-700">
            Invitation group
            <select aria-label={`Invitation group for ${g.name}`} value={selectedGroup(g)}
              onChange={e=>setGroupChoices(previous=>({...previous,[g.id]:e.target.value}))}
              disabled={busy}
              className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base sm:text-sm">
              <option value="">Choose a group</option>
              {groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={()=>void decide("assign_group",[g.id])}
            disabled={busy || !selectedGroup(g) || selectedGroup(g)===g.invitationGroupId}
            className="min-h-11 rounded-xl border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-40">Save group</button>
        </div>
      )}
      {g.canReview && <div className="mt-3 flex flex-wrap gap-2">{g.rsvpStatus==="yes" && g.accessStatus!=="approved" && <button type="button" disabled={busy} onClick={()=>reviewApproval([g.id])} className="min-h-11 rounded-xl bg-emerald-800 px-3 text-xs font-semibold text-white disabled:opacity-40">Approve access</button>}{waiting(g) && <button type="button" disabled={busy} onClick={()=>void decide("decline",[g.id])} className="min-h-11 rounded-xl border px-3 text-xs">Decline</button>}{g.accessStatus==="approved" && <button type="button" disabled={busy} onClick={()=>void decide("revoke",[g.id])} className="min-h-11 rounded-xl border px-3 text-xs text-red-800">Remove access</button>}{g.notificationNeedsPreparation && <button type="button" disabled={busy} onClick={()=>void prepare(g.id)} className="min-h-11 rounded-xl border px-3 text-xs text-emerald-800">Prepare missing approval message</button>}</div>}
    </article>)}
    <dialog ref={approvalDialog} aria-labelledby="guest-approval-heading"
      onCancel={event => { if (busy) event.preventDefault(); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-emerald-100 bg-white p-5 shadow-xl backdrop:bg-stone-950/45 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl sm:p-6">
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        if (approvalReady) void decide("approve", approvalIds);
      }}>
        <h2 id="guest-approval-heading" className="font-serif text-xl font-bold text-stone-900">
          {approvalIds.length === 1 ? "Approve guest access" : "Approve guest access for selected guests"}
        </h2>
        <fieldset disabled={busy} className="space-y-2">
          <legend className="sr-only">{groups.length ? "Invitation groups" : "Guests to approve"}</legend>
          {approvalGuests.map(guest => (
            <div key={guest.id} className="space-y-2 rounded-xl border border-stone-200 p-3">
              <p className="break-words font-semibold text-stone-900">{guest.name}</p>
              {guest.rsvpInvitationName && <p className="text-sm text-stone-600">RSVP from the {guest.rsvpInvitationName} invitation</p>}
              {groups.length > 0 && (
                <label className="block text-sm font-semibold text-stone-700">
                  Invitation group
                  <select aria-label={`Invitation group for ${guest.name}`} value={selectedGroup(guest)} required
                    onChange={event => setGroupChoices(previous => ({ ...previous, [guest.id]: event.target.value }))}
                    className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base">
                    <option value="">Choose a group</option>
                    {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          ))}
        </fieldset>
        {approvalGuests.length !== approvalIds.length && <p role="alert" className="text-sm text-stone-700">A request has changed. Close this window and review the current guest list.</p>}
        {approvalError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{approvalError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => approvalDialog.current?.close()}
            className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Cancel</button>
          <button type="submit" disabled={busy || !approvalReady}
            className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? "Approving…" : "Confirm approval"}
          </button>
        </div>
      </form>
    </dialog>
    {loading && <p role="status" className="py-6 text-sm text-stone-500">Loading guests…</p>}
    {!loading && !shown.length && <p className="py-6 text-sm text-stone-500">{guests.length?"No guests match these filters. Try All or clear the search.":"No guests have joined yet. Share your invitation link above to get started."}</p>}
  </section>;
}
