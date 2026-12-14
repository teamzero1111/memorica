"use client";
import { isVisibleHostTab } from "@/lib/event-navigation";
import { guestInvitationStage } from "@/lib/guest-invitation-stage";
import MobileEventNav, { HostTab } from "@/components/MobileEventNav";
import ContactImport from "@/components/guests/ContactImport";
import GuestJoiningRequests from "@/components/guests/GuestJoiningRequests";
import ShareEventLink from "@/components/guests/ShareEventLink";
import GuestInvitationActions from "@/components/GuestInvitationActions";
import { useWhatsAppDeliveryStatus, WhatsAppDeliveryStatus } from "@/components/guests/WhatsAppDeliveryStatus";
import ChatBot from "@/components/ChatBot";
import EventCreatedCelebration from "@/components/EventCreatedCelebration";
import EventSetupForm from "@/components/EventSetupForm";
import InviteProgressTracker from "@/components/guests/InviteProgressTracker";
import TeamAccessManager from "@/components/roles/TeamAccessManager";
import CelebrationSocialHub from "@/components/social/CelebrationSocialHub";
import { missingEventDetails } from "@/lib/event-setup";
import {
  formatCountdownLabel,
  formatShortDate,
} from "@/lib/format";


import DateInput from "@/components/DateInput";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  AnalyticsEventDTO,
  GuestDTO,
  WeddingDTO,
  TeamMemberDTO,
  encodeUserHintHeader,
  formatWeddingDateRange,
} from "@/lib/types";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Lock,
  MapPin,
  MessagesSquare,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
  UserPlus,
  Users,
  X,
} from "lucide-react";

export default function HostWeddingWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading, openAuthModal, refreshAuth } = useAuth();

  const [activeTab, setActiveTab] = useState<HostTab>("setup");
  const [pendingFeedCount, setPendingFeedCount] = useState(0);
  const initialTabDecidedRef = useRef(false);
  const whatsappDelivery = useWhatsAppDeliveryStatus(params.id, !authLoading && activeTab === "guests");
  const tabContentRef = useRef<HTMLDivElement>(null);
  const handleMobileTabSelect = useCallback((tab: HostTab) => {
    if (!isVisibleHostTab(tab)) return;
    setActiveTab(tab);
    requestAnimationFrame(() => {
      tabContentRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);
  const [wedding, setWedding] = useState<WeddingDTO | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [myRoleLabel, setMyRoleLabel] = useState<"Owner" | "Co-Admin">("Owner");
  const [guests, setGuests] = useState<GuestDTO[]>([]);
  const [organizers, setOrganizers] = useState<TeamMemberDTO[]>([]);
  const [organizerFilter, setOrganizerFilter] = useState("all");
  const [analytics, setAnalytics] = useState<AnalyticsEventDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const showToast = useCallback(
    (type: "success" | "error" | "info", text: string) => {
      setToast({ type, text });
      setTimeout(() => {
        setToast((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    },
    []
  );

  // Event details edit form state
  const [editGroomName, setEditGroomName] = useState("");
  const [editBrideName, setEditBrideName] = useState("");

  const [editEventTitle, setEditEventTitle] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editVenue, setEditVenue] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  const syncUpdatedWedding = useCallback((updated: WeddingDTO) => {
    setWedding(updated);
    setEditGroomName(updated.setup.groomName);
    setEditBrideName(updated.setup.brideName);
    setEditEventTitle(updated.eventTitle);
    setEditDate(new Date(updated.date).toISOString().slice(0, 10));
    setEditEndDate(
      updated.endDate
        ? new Date(updated.endDate).toISOString().slice(0, 10)
        : new Date(updated.date).toISOString().slice(0, 10)
    );
    setEditVenue(updated.venue);
  }, []);

  // Manual guest entry state
  const [manualName, setManualName] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [selectedGuestIds, setSelectedGuestIds] = useState<string[]>([]);
  const [addingGuest, setAddingGuest] = useState(false);
  const manualNameInputRef = useRef<HTMLInputElement>(null);

  // Guest list filtering
  const [guestSearch, setGuestSearch] = useState("");
  const [rsvpFilter, setRsvpFilter] = useState<
    "all" | "remaining" | "invited" | "yes" | "maybe" | "no" | "pending" | "conflicts"
  >("remaining");
  useEffect(() => { setSelectedGuestIds([]); }, [rsvpFilter, guestSearch, organizerFilter]);

  const loadWorkspace = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setAccessError(null);
    try {
      const res = await fetch(`/api/weddings/${params.id}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await res.json();
      if (!res.ok) {
        setAccessError(
          data.error || "You do not have permission to manage this wedding."
        );
        return;
      }
      if (!data.canManage) {
        setAccessError(
          "Only event organizers (Owner or Co-Admins) can manage this celebration workspace."
        );
        return;
      }

      syncUpdatedWedding(data.wedding);
      if (!initialTabDecidedRef.current) {
        initialTabDecidedRef.current = true;
        if (!missingEventDetails(data.wedding).length) {
          setActiveTab("feed");
        }
      }
      setIsOwner(Boolean(data.isOwner));
      setMyRoleLabel(data.detailedRole === "co_admin" ? "Co-Admin" : "Owner");
      setGuests(data.guests || []);
      const teamResponse = await fetch(`/api/weddings/${params.id}/roles`, { cache: "no-store" }).catch(() => null);
      if (teamResponse?.ok) {
        const team = await teamResponse.json().catch(() => ({ members: [] }));
        setOrganizers(team.members || []);
      }
      setAnalytics(data.analytics || []);

    } catch {
      setAccessError("Failed to load wedding workspace.");
    } finally {
      setLoading(false);
    }
  }, [params.id, user?.id, syncUpdatedWedding]);

  useEffect(() => {
    if (!authLoading) void loadWorkspace();
  }, [authLoading, loadWorkspace]);

  useEffect(() => {
    if (!wedding) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/weddings/${wedding.id}/social`, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled) setPendingFeedCount((data.pendingPosts || []).length);
      } catch { /* Badge is best-effort. */ }
    })();
    return () => { cancelled = true; };
  }, [wedding?.id]);

  const handleSaveWeddingDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wedding) return;
    setSavingDetails(true);
    try {
      const startObj = new Date(editDate);
      const endObj = new Date(editEndDate);
      if (isNaN(startObj.getTime()) || isNaN(endObj.getTime())) {
        throw new Error(
          "Please provide both start (From) and end (To) date."
        );
      }
      if (endObj.getTime() < startObj.getTime()) {
        throw new Error(
          "The end date (To) must be on or after the start date (From)."
        );
      }

      const res = await fetch(`/api/weddings/${wedding.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({
          ...(wedding.eventType === "Wedding"
            ? { groomName: editGroomName, brideName: editBrideName }
            : {}),

          eventTitle: editEventTitle,
          date: startObj.toISOString(),
          endDate: endObj.toISOString(),
          venue: editVenue,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update details");
      syncUpdatedWedding(data.wedding);
      await refreshAuth();
      showToast("success", "Wedding details updated.");
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not save details"
      );
    } finally {
      setSavingDetails(false);
    }
  };

  const handleAddManualGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wedding) return;
    if (!manualPhone.trim()) { showToast("error", "Enter the guest’s mobile number."); return; }
    setAddingGuest(true);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/guests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "manual",
          skipDuplicates: false,
          candidates: [
            {
              name: manualName,
              email: manualEmail || undefined,
              phone: manualPhone || undefined,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add guest");

      setGuests(data.guests || []);
      setManualName("");
      setManualEmail("");
      setManualPhone("");
      await loadWorkspace();
      await refreshAuth();

      if (data.duplicatesFlagged && data.duplicatesFlagged.length > 0) {
        showToast(
          "info",
          `Guest added. Note: ${data.duplicatesFlagged[0].reason}`
        );
      } else {
        showToast("success", "Guest added to your invitation list.");
      }
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Failed to add guest"
      );
    } finally {
      setAddingGuest(false);
    }
  };

  const handleResolveConflict = async (
    guestId: string,
    resolution: "accept_incoming" | "keep_original" | "split_into_new_guest"
  ) => {
    if (!wedding) return;
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/guests`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resolve_conflict",
          guestId,
          resolution,
        }),
      });
      if (!res.ok) throw new Error("Failed to resolve conflict");
      await loadWorkspace();
      await refreshAuth();
      showToast("success", "Guest record conflict resolved.");
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not resolve conflict"
      );
    }
  };

  const handleDeleteGuest = async (guestId: string, guestName: string) => {
    if (!wedding) return;
    const res = await fetch(`/api/weddings/${wedding.id}/guests`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_guest",
        guestId,
      }),
    });
    if (res.ok) {
      await loadWorkspace();
      await refreshAuth();
      showToast("info", `Removed ${guestName} from the guest list.`);
    }
  };

  const handleResetGuestClaim = async (guestId: string, guestName: string) => {
    if (!wedding) return;
    const confirmed = window.confirm(
      `Reset the Google sign-in link for ${guestName}? This unlinks their Google account and revokes their guest access. They can claim the invitation again with the correct account.`
    );
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/guests`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_guest_claim", guestId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Could not reset the sign-in link."
        );
      }
      if (Array.isArray(data?.guests)) setGuests(data.guests);
      await refreshAuth();
      showToast(
        "success",
        `Reset the Google sign-in link for ${guestName}. They can now claim the invitation again.`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not reset the sign-in link."
      );
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-center space-y-3">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-rose-200 border-t-rose-700" />
        <p className="text-sm text-stone-600">Loading wedding workspace...</p>
      </div>
    );
  }

  if (accessError || !wedding) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-700">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">
            Host Access Required
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            {accessError ||
              "Only the verified owner of this wedding event can manage its guest list, details, and updates."}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-800 transition"
              >
                Sign In as Event Host
              </button>
            )}
            <Link
              href="/"
              className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const scopedGuests = guests.filter(guest => organizerFilter === "all" || (organizerFilter === "earlier" ? !guest.addedByUserId : guest.addedByUserId === organizerFilter));
  const conflictGuests = scopedGuests.filter((g) => Boolean(g.hasConflict && g.conflict));
  const remainingGuestsCount = scopedGuests.filter(
    (g) => guestInvitationStage(g) === "remaining"
  ).length;

  const organizerNames = new Map<string, string>();
  organizers.filter(member => member.role === "owner" || member.role === "co_admin").forEach(member => organizerNames.set(member.userId, `${member.name}${member.role === "owner" ? " (Host)" : ""}`));
  guests.forEach(guest => { if (guest.addedByUserId && !organizerNames.has(guest.addedByUserId)) organizerNames.set(guest.addedByUserId, guest.addedByName || "Former organizer"); });
  const filteredGuests = scopedGuests.filter((g) => {
    if (rsvpFilter === "invited" && guestInvitationStage(g) === "remaining") return false;
    if (rsvpFilter === "conflicts" && !g.hasConflict) return false;
    if (!["all", "invited", "conflicts"].includes(rsvpFilter) && guestInvitationStage(g) !== rsvpFilter) return false;
    if (!guestSearch.trim()) return true;
    const q = guestSearch.toLowerCase();
    return (
      g.name.toLowerCase().includes(q) ||
      (g.email && g.email.toLowerCase().includes(q)) ||
      (g.phone && g.phone.toLowerCase().includes(q))
    );
  });

  const stats = {
    total: scopedGuests.length,
    yes: scopedGuests.filter((g) => g.rsvpStatus === "yes").length,
    maybe: scopedGuests.filter((g) => g.rsvpStatus === "maybe").length,
    no: scopedGuests.filter((g) => g.rsvpStatus === "no").length,
    pending: scopedGuests.filter((g) => guestInvitationStage(g) === "pending").length,
    sharedOrMore: scopedGuests.filter((g) => g.invitationStatus !== "not_shared")
      .length,
    openedOrMore: scopedGuests.filter(
      (g) =>
        g.invitationStatus === "opened" || g.invitationStatus === "responded"
    ).length,
    responded: scopedGuests.filter((g) => g.invitationStatus === "responded").length,
    registered: scopedGuests.filter((g) => Boolean(g.linkedUserId)).length,
  };

  return (
    <div className={`event-workspace mood-${wedding.moodTheme} mx-auto max-w-6xl px-4 pt-5 sm:py-8 space-y-5 ${activeTab === "guests" && selectedGuestIds.length ? "pb-56" : "pb-28"}`}>
      {toast && (
        <div
          className={`fixed bottom-28 left-4 right-4 sm:bottom-5 sm:left-auto sm:right-5 z-[70] max-w-md rounded-2xl border p-4 shadow-xl flex items-start gap-3 transition-all ${
            toast.type === "success"
              ? "bg-emerald-950 text-white border-emerald-700"
              : toast.type === "error"
              ? "bg-red-950 text-white border-red-700"
              : "bg-stone-900 text-white border-stone-700"
          }`}
        >
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed font-medium">{toast.text}</div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-stone-400 hover:text-white ml-2"
          >
            ✕
          </button>
        </div>
      )}

      <EventCreatedCelebration eventId={wedding.id} />
      <MobileEventNav active={activeTab} ready={!missingEventDetails(wedding).length} onSelect={handleMobileTabSelect} />
      <ChatBot weddingId={wedding.id} launcherHidden={activeTab === "guests" && selectedGuestIds.length > 0} onNavigateTab={(tab) => {
                  if (isVisibleHostTab(tab)) {
                    setActiveTab(tab as HostTab);
                  }
                }} />
      {/* Header Banner */}
      <div className="event-hero rounded-3xl border border-rose-200 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mood-badge inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                <Sparkles className="h-3 w-3" />
                {wedding.eventType === "Other" ? wedding.otherEventType : wedding.eventType} · {myRoleLabel}
              </span>
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                {formatCountdownLabel(wedding.date, wedding.endDate)}
              </span>
              <span className="hidden sm:inline text-xs text-stone-400 font-mono">
                /invite/{wedding.slug}
              </span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
              {wedding.eventTitle}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-stone-600">
              <span className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-rose-700 shrink-0" />
                <span>
                  {formatWeddingDateRange(wedding.date, wedding.endDate)}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-rose-700 shrink-0" />
                {wedding.venue}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {missingEventDetails(wedding).length === 0 && <><Link
              href={`/invite/${wedding.slug}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-100 transition"
            >
              Public Invitation
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            </>}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-rose-100">
          {[
            { label: "Remaining", count: remainingGuestsCount, filter: "remaining" },
            { label: "RSVP pending", count: stats.pending, filter: "pending" },
            { label: "Yes · Attending", count: stats.yes, filter: "yes" },
            { label: "No · Declined", count: stats.no, filter: "no" },
          ].map(item => <button key={item.filter} type="button" disabled={!!missingEventDetails(wedding).length}
            onClick={() => {setRsvpFilter(item.filter as typeof rsvpFilter); setActiveTab("guests");}}
            className="min-h-16 rounded-xl border border-emerald-200/70 bg-white/80 px-3.5 py-2.5 text-left disabled:opacity-50">
            <span className="block text-xs text-stone-600">{item.label}</span>
            <span className="block text-lg font-bold text-emerald-900">{item.count}</span>
          </button>)}
        </div>

        <div className="hidden sm:flex flex-wrap gap-1.5 pt-2 border-t border-stone-100">
          {[
            {
              id: "feed" as HostTab,
              label: "Feed",
              icon: MessagesSquare,
              badge: pendingFeedCount > 0 ? pendingFeedCount : null,
            },
            { id: "setup" as HostTab, label: "Setup", icon: Edit3, badge: null },
            {
              id: "guests" as HostTab,
              label: `Guests & Invitations (${guests.length})`,
              icon: Users,
              badge:
                conflictGuests.length > 0
                  ? conflictGuests.length
                  : remainingGuestsCount > 0
                  ? remainingGuestsCount
                  : null,
            },
            {
              id: "share" as HostTab,
              label: "Invitation cards",
              icon: Share2,
              badge: null,
            },
            {
              id: "team" as HostTab,
              label: "Co-admins",
              icon: ShieldCheck,
              badge: null,
            },
            {
              id: "overview" as HostTab,
              label: "Event Details",
              icon: Edit3,
              badge: null,
            },
            {
              id: "analytics" as HostTab,
              label: "Insights",
              icon: BarChart3,
              badge: null,
            },
          ]
            .filter(t => isVisibleHostTab(t.id))
            .filter(
              (t) =>
                !missingEventDetails(wedding).length ||
                [
                  "feed",
                  "setup",
                  "share",
                  "team",
                  "overview",
                ].includes(t.id)
            )
            .map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "bg-rose-700 text-white shadow-sm"
                    : "bg-stone-50 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {t.badge && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                      active
                        ? "bg-amber-300 text-stone-950"
                        : "bg-amber-500 text-white"
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {!missingEventDetails(wedding).length && <GuestJoiningRequests eventId={wedding.id} onChanged={async()=>{await loadWorkspace(true);await refreshAuth(true);}}/>}
      <div ref={tabContentRef} className="scroll-mt-20 space-y-5">
      {activeTab === "feed" && <CelebrationSocialHub slugOrId={wedding.id} embedded onPendingCountChange={setPendingFeedCount} />}
      {activeTab === "setup" && <EventSetupForm key={wedding.id} wedding={wedding} onNext={() => setActiveTab("share")} onInvite={() => setActiveTab("guests")} onSaved={syncUpdatedWedding} />}
      {activeTab !== "setup" && missingEventDetails(wedding).length > 0 && <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 text-sm">Complete the couple’s names, event details and overall invitation card before inviting contacts. <button onClick={()=>setActiveTab("setup")} className="underline font-semibold">Complete event details</button></div>}

      {/* TAB 1: GUEST LIST & CONTACT IMPORT */}
      {activeTab === "guests" && !missingEventDetails(wedding).length && (
        <div className="space-y-6">
          <ShareEventLink slug={wedding.slug} title={wedding.eventTitle}/>
          <InviteProgressTracker
            guests={scopedGuests}
            onQuickFilterRemaining={() => setRsvpFilter("remaining")}
          />

          {conflictGuests.length > 0 && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-5 space-y-4 shadow-sm">
              <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-amber-950">
                    Conflicting RSVP Responses Need Review ({conflictGuests.length})
                  </h3>
                  <p className="text-xs text-amber-800 mt-0.5">
                    A guest submitted an RSVP that matched an existing contact
                    under a different name or matched two separate guest
                    records. Choose how to resolve each record below.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {conflictGuests.map((cg) => (
                  <div
                    key={cg.id}
                    className="rounded-xl bg-white border border-amber-200 p-4 space-y-3"
                  >
                    <div className="text-xs font-medium text-amber-900 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
                      {cg.conflict?.reason}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-lg border border-stone-200 p-3 bg-stone-50">
                        <div className="font-bold text-stone-500 uppercase text-[10px] mb-1">
                          Existing Guest Record
                        </div>
                        <div className="font-semibold text-stone-900">
                          {cg.name}
                        </div>
                        <div className="text-stone-600">
                          {cg.email || "No email"} • {cg.phone || "No phone"}
                        </div>
                        <div className="mt-1">
                          Current RSVP:{" "}
                          <span className="font-bold uppercase text-rose-700">
                            {cg.rsvpStatus}
                          </span>
                          {cg.rsvpNote && (
                            <span className="block italic text-stone-500 mt-0.5">
                              &ldquo;{cg.rsvpNote}&rdquo;
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="rounded-lg border border-emerald-200 p-3 bg-emerald-50/50">
                        <div className="font-bold text-emerald-700 uppercase text-[10px] mb-1">
                          New Incoming RSVP
                        </div>
                        <div className="font-semibold text-stone-900">
                          {cg.conflict?.incomingName}
                        </div>
                        <div className="text-stone-600">
                          {cg.conflict?.incomingEmail || cg.email} •{" "}
                          {cg.conflict?.incomingPhone || cg.phone}
                        </div>
                        <div className="mt-1">
                          Incoming RSVP:{" "}
                          <span className="font-bold uppercase text-emerald-700">
                            {cg.conflict?.incomingRsvpStatus}
                          </span>
                          {cg.conflict?.incomingNote && (
                            <span className="block italic text-stone-600 mt-0.5">
                              &ldquo;{cg.conflict.incomingNote}&rdquo;
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveConflict(cg.id, "accept_incoming")
                        }
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition"
                      >
                        Accept New Response & Merge
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveConflict(cg.id, "split_into_new_guest")
                        }
                        className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 transition"
                      >
                        Keep Both as Separate Guests
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveConflict(cg.id, "keep_original")
                        }
                        className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100 transition"
                      >
                        Keep Existing & Ignore Incoming
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <ContactImport eventId={wedding.id} guests={guests} onAdded={async()=>{await loadWorkspace();await refreshAuth();}}/>

            {/* Manual Guest Entry Form */}
            <div className="lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <UserPlus className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-stone-900">
                    Add Guest Manually
                  </h2>
                  <p className="text-xs text-stone-500">
                    Enter your guest&apos;s name and mobile number. Email is optional.
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddManualGuest} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Guest Full Name *
                    </label>
                    <input
                      ref={manualNameInputRef}
                      type="text"
                      required
                      placeholder="e.g. Priya Sharma"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="+91 98111 22233"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Email Address (optional)
                    </label>
                    <input
                      type="email"
                      placeholder="priya@example.com"
                      value={manualEmail}
                      onChange={(e) => setManualEmail(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-stone-400">
                    Duplicate phone numbers or emails are automatically flagged.
                  </span>
                  <button
                    type="submit"
                    disabled={addingGuest}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50 transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {addingGuest ? "Adding..." : "Add Guest"}
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <label className="block min-w-0 text-sm font-medium sm:w-64">Added by organizer
                <select value={organizerFilter} onChange={event => setOrganizerFilter(event.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white p-3">
                  <option value="all">All organizers</option>
                  {Array.from(organizerNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  {guests.some(guest => !guest.addedByUserId) && <option value="earlier">Added before tracking / guest RSVPs</option>}
                </select>
              </label>
              <div className="relative flex-1 w-full sm:max-w-sm">
                <Search className="h-4 w-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search guests by name, email, or phone..."
                  value={guestSearch}
                  onChange={(e) => setGuestSearch(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-stone-50 pl-9 pr-3 py-2 text-xs focus:border-rose-600 focus:bg-white focus:outline-none"
                />
              </div>

            </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "remaining", label: `Remaining (${remainingGuestsCount})` },
                    { id: "pending", label: `RSVP pending (${stats.pending})` },
                    { id: "yes", label: `Yes (${stats.yes})` },
                    ...(stats.maybe ? [{ id: "maybe", label: `Maybe (${stats.maybe})` }] : []),
                    { id: "no", label: `No (${stats.no})` },
                    { id: "all", label: `All (${scopedGuests.length})` },
                    ...(conflictGuests.length > 0
                      ? [
                          {
                            id: "conflicts",
                            label: `Conflicts (${conflictGuests.length})`,
                          },
                        ]
                      : []),
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    aria-pressed={rsvpFilter === f.id}
                    type="button"
                    onClick={() =>
                      setRsvpFilter(
                        f.id as
                          | "all"
                          | "remaining"
                          | "invited"
                          | "yes"
                          | "maybe"
                          | "no"
                          | "pending"
                          | "conflicts"
                      )
                    }
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      rsvpFilter === f.id
                        ? "bg-stone-900 text-white"
                        : f.id === "remaining" && remainingGuestsCount > 0
                        ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                        : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

            {rsvpFilter === "pending" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
              <p className="text-sm text-amber-950">These guests have been invited and haven’t replied yet. WhatsApp acceptance does not confirm delivery.</p>
              <button type="button" disabled className="min-h-11 rounded-xl border border-amber-300 px-3 text-sm font-semibold opacity-60">Send RSVP reminder · Coming later</button>
              <p className="text-xs text-amber-900">A separate approved WhatsApp reminder template is needed before reminders can be sent.</p>
            </div>}
            <div className="space-y-2">
              <button type="button" disabled={whatsappDelivery.loading} onClick={() => { void whatsappDelivery.refresh(); }} className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold text-emerald-800 disabled:opacity-50">{whatsappDelivery.loading ? "Refreshing delivery status…" : "Refresh WhatsApp delivery status"}</button>
              {whatsappDelivery.error && <p role="alert" className="text-sm text-red-800">{whatsappDelivery.error}</p>}
            </div>
            {guests.length > 0 && <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Select all visible guests" checked={filteredGuests.length > 0 && filteredGuests.every(g=>selectedGuestIds.includes(g.id))} disabled={!filteredGuests.length} onChange={e=>setSelectedGuestIds(prev=>e.target.checked?Array.from(new Set([...prev,...filteredGuests.map(g=>g.id)])):prev.filter(id=>!filteredGuests.some(g=>g.id===id)))}/>Select all visible guests</label>
              <GuestInvitationActions wedding={wedding} guests={filteredGuests.filter(g=>selectedGuestIds.includes(g.id))} onCompleted={async ids => {
                setSelectedGuestIds(prev => prev.filter(id => !ids.includes(id)));
                const response = await fetch(`/api/weddings/${wedding.id}/guests`, { cache: "no-store" });
                const data = await response.json();
                if (!response.ok) throw new Error("Could not refresh guest statuses.");
                setGuests(data.guests || []);
                await whatsappDelivery.refresh();
              }}/>
            </div>}

            {filteredGuests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-200 p-8 text-center text-xs text-stone-500">
                {guests.length === 0
                  ? "Your guest list is empty. Add guests manually or import contacts above to get started."
                  : rsvpFilter === "remaining" ? "No guests remaining to invite. Check RSVP pending for guests awaiting a reply." : "No guests match your current search or filter."}
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {filteredGuests.map((g) => (
                  <div
                    key={g.id}
                    className="guest-row py-4 flex flex-row items-start sm:items-center justify-between gap-3"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <label className="flex h-11 w-9 shrink-0 items-start justify-center pt-1"><input type="checkbox" className="h-5 w-5 accent-rose-700" aria-label={`Select ${g.name}`} checked={selectedGuestIds.includes(g.id)} onChange={e=>setSelectedGuestIds(prev=>e.target.checked?[...prev,g.id]:prev.filter(id=>id!==g.id))}/></label>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-stone-900">
                          {g.name}
                        </span>

                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            g.rsvpStatus === "yes"
                              ? "bg-emerald-100 text-emerald-800"
                              : g.rsvpStatus === "maybe"
                              ? "bg-amber-100 text-amber-800"
                              : g.rsvpStatus === "no"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-stone-100 text-stone-600"
                          }`}
                        >
                          RSVP: {g.rsvpStatus}
                        </span>

                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            g.invitationStatus === "responded"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : g.invitationStatus === "opened"
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : g.invitationStatus === "link_shared"
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-amber-200 bg-amber-50/70 text-amber-900"
                          }`}
                        >
                          {g.invitationStatus === "not_shared" &&
                            "Remaining · Not Yet Invited"}
                          {g.invitationStatus === "link_shared" &&
                            "Invitation Shared"}
                          {g.invitationStatus === "opened" &&
                            "Invitation Opened"}
                          {g.invitationStatus === "responded" &&
                            "RSVP Submitted"}
                        </span>

                        {g.linkedUserId && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                            Google linked
                          </span>
                        )}

                      </div>

                      <WhatsAppDeliveryStatus deliveries={whatsappDelivery.deliveries.filter(delivery => delivery.guestId === g.id)} onRetryChange={whatsappDelivery.changeRetry}/>
                      <p className="text-xs text-emerald-800">{g.addedByName ? `Added by ${g.addedByName}` : g.source === "self_rsvp" ? "Joined through an invitation" : "Added before organizer tracking"}</p>
                      <div className="text-xs text-stone-500 flex flex-wrap items-center gap-3">
                        {g.email && <span>{g.email}</span>}
                        {g.phone && <span>{g.phone}</span>}
                        {(g.plannedArrival || g.plannedDeparture) && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <Calendar className="h-3 w-3" />
                            Planned: {formatShortDate(g.plannedArrival) || "TBD"}
                            {g.plannedDeparture &&
                            g.plannedDeparture !== g.plannedArrival
                              ? ` – ${formatShortDate(g.plannedDeparture)}`
                              : ""}
                            {!g.sharePlannedDates && " (Private)"}
                          </span>
                        )}
                      </div>

                      {g.rsvpNote && (
                        <div className="text-xs italic text-stone-600 bg-stone-50 rounded-lg px-2.5 py-1 border border-stone-200/60 inline-block mt-1">
                          &ldquo;{g.rsvpNote}&rdquo;
                        </div>
                      )}
                    </div>

                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {g.linkedUserId && (
                        <button
                          type="button"
                          onClick={() => handleResetGuestClaim(g.id, g.name)}
                          className="rounded-lg border border-stone-200 p-1.5 text-stone-400 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200"
                          title="Reset Google sign-in link"
                        >
                          <Unlink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteGuest(g.id, g.name)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                        title="Remove guest"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "share" && <EventSetupForm mode="invitations" wedding={wedding} onSaved={syncUpdatedWedding} onInvite={() => setActiveTab("guests")} />}

      {activeTab === "team" && <TeamAccessManager weddingId={wedding.id} />}

      {/* TAB 4: EDIT WEDDING DETAILS */}
      {activeTab === "overview" && (
        <div className="max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-5">
          <div>
            <h2 className="font-serif text-xl font-bold text-stone-900">
              Edit Event Details
            </h2>
            <p className="text-xs text-stone-500">
              Changes immediately update your invitation page.
            </p>
          </div>

          <form onSubmit={handleSaveWeddingDetails} className="space-y-4">
            {wedding.eventType === "Wedding" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Groom’s name (for WhatsApp)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder="e.g. Arjun"
                    value={editGroomName}
                    onChange={(e) => setEditGroomName(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Bride’s name (for WhatsApp)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder="e.g. Meera"
                    value={editBrideName}
                    onChange={(e) => setEditBrideName(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Event Title *
              </label>
              <input
                type="text"
                required
                value={editEventTitle}
                onChange={(e) => setEditEventTitle(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  From (Start Date) *
                </label>
                <DateInput
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditDate(val);
                    if (val && (!editEndDate || editEndDate < val)) {
                      setEditEndDate(val);
                    }
                  }}
                  className="block w-full max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  To (End Date) *
                </label>
                <DateInput
                  type="date"
                  required
                  min={editDate || undefined}
                  value={editEndDate}
                  onChange={(e) => setEditEndDate(e.target.value)}
                  className="block w-full max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Venue *
              </label>
              <input
                type="text"
                required
                value={editVenue}
                onChange={(e) => setEditVenue(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-stone-100">
              {isOwner ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      confirm(
                        "Are you sure you want to delete this wedding event? Guests will no longer be able to access its invitation or updates."
                      )
                    ) {
                      await fetch(`/api/weddings/${wedding.id}`, {
                        method: "DELETE",
                      });
                      await refreshAuth();
                      router.push("/");
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Wedding
                </button>
              ) : (
                <span className="text-xs text-stone-400">
                  Only the event Owner can delete this celebration.
                </span>
              )}

              <button
                type="submit"
                disabled={savingDetails}
                className="rounded-xl bg-rose-700 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50"
              >
                {savingDetails ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 5: INSIGHTS & ACTIVITY */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-5">
            <div>
              <h2 className="font-serif text-xl font-bold text-stone-900">
                Invitation & RSVP Funnel
              </h2>
              <p className="text-xs text-stone-500">
                Track how guests engage with your wedding invitation and live
                updates.
              </p>
            </div>

            <div className="space-y-3">
              {[
                {
                  label: "Guests Added to Invitation List",
                  count: stats.total,
                  pct: stats.total ? 100 : 0,
                  color: "bg-stone-800",
                },
                {
                  label: "Invitation Link Shared",
                  count: stats.sharedOrMore,
                  pct: stats.total
                    ? Math.round((stats.sharedOrMore / stats.total) * 100)
                    : 0,
                  color: "bg-amber-600",
                },
                {
                  label: "Invitation Opened",
                  count: stats.openedOrMore,
                  pct: stats.total
                    ? Math.round((stats.openedOrMore / stats.total) * 100)
                    : 0,
                  color: "bg-blue-600",
                },
                {
                  label: "RSVP Submitted (Yes / No / Maybe)",
                  count: stats.responded,
                  pct: stats.total
                    ? Math.round((stats.responded / stats.total) * 100)
                    : 0,
                  color: "bg-rose-600",
                },
                {
                  label: "Registered & Verified for Live Updates",
                  count: stats.registered,
                  pct: stats.total
                    ? Math.round((stats.registered / stats.total) * 100)
                    : 0,
                  color: "bg-emerald-600",
                },
              ].map((step) => (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-800">
                      {step.label}
                    </span>
                    <span className="font-mono text-stone-600">
                      {step.count} ({step.pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${step.color} transition-all`}
                      style={{ width: `${Math.max(step.pct, 2)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-stone-900">
              Recent Activity ({analytics.length})
            </h3>
            <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto">
              {analytics.map((ev) => (
                <div
                  key={ev.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-800">
                      {ev.eventType}
                    </span>
                    <span className="text-stone-800 font-medium">
                      {ev.summary}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-stone-400 shrink-0">
                    <span>{ev.actorRole}</span>
                    <span>
                      {new Date(ev.createdAt).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
