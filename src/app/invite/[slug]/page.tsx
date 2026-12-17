"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { WeddingEnvelope } from "@/components/invitations/WeddingEnvelope";
import InvitationContents from "@/components/invitations/InvitationContents";
import GuestSignInBanner from "@/components/invitations/GuestSignInBanner";
import GuestRsvp, { type RsvpGuest } from "@/components/invitations/GuestRsvp";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";

interface PublicInvitation extends InvitationPreviewModel {
  id: string;
  slug: string;
  selectedInvitationKey: string;
  selectedInvitationTarget?: string;
  selectedInvitationTitle?: string;
  selectedCard?: InvitationPreviewModel["previewCard"];
}
interface InvitationData {
  wedding: PublicInvitation;
  personalizedGuest: RsvpGuest | null;
  viewerAccess: { canViewUpdates: boolean; canManage: boolean };
}
function PublicInvitationPage() {
  const { slug } = useParams<{ slug: string }>();
  const query = useSearchParams();
  const invitation = query.get("invitation") || "overall";
  const token = query.get("guest") || undefined;
  const { user, invitedWeddings, loading: authLoading } = useAuth();
  const [data, setData] = useState<InvitationData | null>(null);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState(false);
  const userId = user?.id;
  const liveAccess = invitedWeddings.find(event=>event.slug===slug)?.myAccessStatus;
  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ invitation });
      if (token) params.set("guest", token);
      const res = await fetch(`/api/invite/${slug}?${params}`, { cache: "no-store", credentials: "same-origin" });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Invitation unavailable.");
      setData(result); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load the invitation."); }
  }, [slug, invitation, token]);
  useEffect(() => { if (!authLoading) void load(); }, [load, userId, authLoading, liveAccess]);
  if (error) return <div className="mx-auto max-w-md space-y-4 p-8 text-center"><h1 className="font-serif text-2xl">Invitation unavailable</h1><p className="text-sm text-stone-600">{error}</p><button type="button" onClick={() => void load()} className="min-h-11 px-4 text-emerald-800 underline">Try again</button><Link href="/" className="block text-sm underline">Return to Memorica</Link></div>;
  if (!data) return <p role="status" className="p-8 text-center text-sm text-stone-600">Opening your invitation…</p>;
  const publicModel: InvitationPreviewModel = {
    eventTitle: data.wedding.eventTitle,
    eventType: data.wedding.eventType,
    date: data.wedding.date,
    endDate: data.wedding.endDate,
    venue: data.wedding.venue,
    description: data.wedding.description,
    setup: data.wedding.setup,
    selectedInvitationKey: data.wedding.selectedInvitationKey,
    selectedInvitationTarget: data.wedding.selectedInvitationTarget,
    previewCard: data.wedding.selectedCard || null,
    previewTitle: data.wedding.selectedInvitationTitle || null,
  };
  return <WeddingEnvelope enabled={data.wedding.eventType === "Wedding"} brideName={data.wedding.setup.brideName} groomName={data.wedding.setup.groomName} storageKey={`memorica:opened:${slug}:${invitation}`} onReveal={() => setRevealed(true)}>
    <InvitationContents event={publicModel} guestName={data.personalizedGuest?.name} topContent={<GuestSignInBanner inviteToken={token || data.personalizedGuest?.inviteToken} canViewUpdates={data.viewerAccess.canViewUpdates} canManage={data.viewerAccess.canManage} slug={slug} rsvpStatus={data.personalizedGuest?.rsvpStatus} accessStatus={data.personalizedGuest?.accessStatus}/> }>
      <GuestRsvp key={`${slug}:${invitation}:${token || "public"}`} slug={slug} invitationKey={data.wedding.selectedInvitationKey} inviteToken={token} guest={data.personalizedGuest} revealed={revealed} canViewUpdates={data.viewerAccess.canViewUpdates} canManage={data.viewerAccess.canManage} confirmAfterSignIn={query.get("rsvp") === "confirm" && (!data.personalizedGuest || data.personalizedGuest.rsvpStatus === "pending")} onSaved={load}/>
    </InvitationContents>
  </WeddingEnvelope>;
}
export default function Page() { return <Suspense fallback={<p className="p-8 text-center text-sm">Opening your invitation…</p>}><PublicInvitationPage/></Suspense>; }
