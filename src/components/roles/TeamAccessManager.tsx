"use client";

import { useCallback, useEffect, useState } from "react";
import { Crown, Mail, ShieldCheck, Trash2 } from "lucide-react";
import { RoleInviteDTO, TeamMemberDTO } from "@/lib/types";

function emailResult(status: string) {
  if (status === "accepted_by_provider") return "The invitation email was accepted for sending. They’ll get access after signing in and accepting it.";
  if (status === "not_configured") return "Invitation saved. Email sending needs to be set up before an acceptance email can be sent.";
  return "Invitation saved, but email sending could not be confirmed. Check the email setup before trying again.";
}

export default function TeamAccessManager({ weddingId }: { weddingId: string }) {
  const [isOwner, setIsOwner] = useState(false);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [members, setMembers] = useState<TeamMemberDTO[]>([]);
  const [invites, setInvites] = useState<RoleInviteDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const setTeam = (data: { members: TeamMemberDTO[]; invites: RoleInviteDTO[] }) => {
    setMembers(data.members.filter(member => member.role === "owner" || member.role === "co_admin"));
    setInvites(data.invites.filter(invite => invite.role === "co_admin"));
  };
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/weddings/${weddingId}/roles`, { cache: "no-store" });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load organizer access.");
      setTeam(data); setIsOwner(Boolean(data.isOwner)); setEmailConfigured(Boolean(data.emailConfigured));
    } catch (err) { setError(true); setNotice(err instanceof Error ? err.message : "Unable to load organizer access."); }
    finally { setLoading(false); }
  }, [weddingId]);
  useEffect(() => { void load(); }, [load]);
  async function send(inviteId?: string) {
    if (busy) return;
    setBusy(true); setNotice(""); setError(false);
    try {
      const response = await fetch(`/api/weddings/${weddingId}/roles`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inviteId ? { action: "resend", inviteId } : { role: "co_admin", name, email }),
      });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to save invitation.");
      setTeam(data); setNotice(emailResult(data.emailStatus));
      if (!inviteId) { setName(""); setEmail(""); }
    } catch (err) { setError(true); setNotice(err instanceof Error ? err.message : "Unable to invite co-admin."); }
    finally { setBusy(false); }
  }
  async function revoke(query: string) {
    setBusy(true); setNotice(""); setError(false);
    try {
      const response = await fetch(`/api/weddings/${weddingId}/roles?${query}`, { method: "DELETE" });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to remove access.");
      setTeam(data); setNotice("Organizer access updated.");
    } catch (err) { setError(true); setNotice(err instanceof Error ? err.message : "Unable to remove access."); }
    finally { setBusy(false); }
  }
  if (loading) return <p role="status" className="rounded-2xl border bg-white p-6 text-sm text-stone-500">Loading organizer access…</p>;
  return <div className="space-y-5">
    <section className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-5 space-y-2">
      <ShieldCheck className="h-7 w-7 text-emerald-700" /><h2 className="font-serif text-2xl font-bold">Invite family to help organize</h2>
      <p className="text-sm text-stone-600">Co-admins plan together — update event details, share the invitation link and keep an eye on every RSVP. Only the event Owner can delete it.</p>
      <p className="text-xs text-stone-500">Only the event owner can invite or remove co-admins. Invited people must sign in with the Google account for their invited email and accept first.</p>
    </section>
    {isOwner && <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
      <h3 className="font-serif text-xl font-bold">Add a co-admin</h3>
      {!emailConfigured && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Organizer email sending hasn’t been set up yet. You can save an invitation now and send its acceptance email once setup is complete.</p>}
      <form onSubmit={event => { event.preventDefault(); void send(); }} className="space-y-4">
        <label className="block text-sm font-medium">Google account email *<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="family.member@gmail.com" className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 p-3" /></label>
        <label className="block text-sm font-medium">Name (optional)<input maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Rohan Sharma" className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 p-3" /></label>
        <button type="submit" disabled={busy} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white disabled:opacity-50"><Mail size={17} />{busy ? "Saving…" : emailConfigured ? "Send co-admin invitation" : "Save co-admin invitation"}</button>
      </form>
    </section>}
    {notice && <p role={error ? "alert" : "status"} className={`rounded-xl p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-900"}`}>{notice}</p>}
    <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
      <h3 className="font-serif text-xl font-bold">Active organizers ({members.length})</h3>
      {members.map(member => <div key={member.userId} className="flex items-center justify-between gap-3 border-t border-stone-100 pt-3">
        <div className="min-w-0"><p className="font-semibold break-words">{member.name}</p><p className="text-xs text-stone-500">{member.role === "owner" ? <span className="inline-flex items-center gap-1"><Crown size={12} />Event owner</span> : "Co-admin"}</p></div>
        {isOwner && member.role !== "owner" && <button type="button" disabled={busy} onClick={() => void revoke(`userId=${encodeURIComponent(member.userId)}`)} className="min-h-11 shrink-0 rounded-xl border px-3 text-sm text-red-700" aria-label={`Remove ${member.name}`}><Trash2 size={16} /></button>}
      </div>)}
    </section>
    {!!invites.length && <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
      <h3 className="font-serif text-xl font-bold">Waiting for acceptance ({invites.length})</h3>
      {invites.map(invite => <div key={invite.id} className="space-y-2 border-t border-stone-100 pt-3">
        <p className="font-semibold break-words">{invite.name}</p><p className="break-all text-sm text-stone-500">{invite.email}</p>
        <p className="text-xs text-stone-600">{!invite.email ? "This earlier invitation needs a Google email. Revoke it and add the co-admin again using their email." : invite.expiresAt && new Date(invite.expiresAt).getTime() < Date.now() ? "Expired · send a new email" : invite.emailStatus === "accepted_by_provider" ? "Email accepted for sending · awaiting acceptance" : invite.emailStatus === "not_configured" ? "Email setup needed" : invite.emailStatus === "sending" ? "Email is being sent" : "Email not confirmed"}</p>
        {isOwner && <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !emailConfigured || !invite.email} onClick={() => void send(invite.id)} className="min-h-11 rounded-xl border border-emerald-300 px-3 text-sm font-semibold text-emerald-800 disabled:opacity-40">Send acceptance email</button><button type="button" disabled={busy} onClick={() => void revoke(`inviteId=${encodeURIComponent(invite.id)}`)} className="min-h-11 rounded-xl border px-3 text-sm text-red-700">Revoke invitation</button></div>}
      </div>)}
    </section>}
  </div>;
}
