"use client";
import { isVisibleHostTab } from "@/lib/event-navigation";
import { guestInvitationStage } from "@/lib/guest-invitation-stage";
import MobileEventNav, { HostTab } from "@/components/MobileEventNav";
import GuestJoiningRequests from "@/components/guests/GuestJoiningRequests";
import HostApprovalAlertFields from "@/components/guests/HostApprovalAlertFields";
import GuestRoster from "@/components/guests/GuestRoster";
import ChatBot from "@/components/ChatBot";
import EventCreatedCelebration from "@/components/EventCreatedCelebration";
import EventSetupForm from "@/components/EventSetupForm";
import ShareInvitationLink from "@/components/guests/ShareInvitationLink";
import TeamAccessManager from "@/components/roles/TeamAccessManager";
import CelebrationSocialHub from "@/components/social/CelebrationSocialHub";
import { missingEventDetails } from "@/lib/event-setup";
import { formatCountdownLabel } from "@/lib/format";


import DateInput from "@/components/DateInput";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  AnalyticsEventDTO,
  GuestDTO,
  WeddingDTO,
  encodeUserHintHeader,
  formatWeddingDateRange,
} from "@/lib/types";
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Lock,
  MapPin,
  MessagesSquare,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

export default function HostWeddingWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading, openAuthModal, refreshAuth } = useAuth();

  const [activeTab, setActiveTab] = useState<HostTab>("setup");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const assistantScrollRef = useRef(0);
  const [rosterFilter, setRosterFilter] = useState<"all" | "waiting">("all");
  const [pendingFeedCount, setPendingFeedCount] = useState(0);
  const initialTabDecidedRef = useRef(false);
  const handleMobileTabSelect = useCallback((tab: HostTab) => {
    if (!isVisibleHostTab(tab)) return;
    if (tab === "guests") setRosterFilter("all");
    setAssistantOpen(false);
    setActiveTab(tab);
  }, []);
  const openAssistant = useCallback(() => {
    assistantScrollRef.current = window.scrollY;
    setAssistantOpen(true);
  }, []);
  const handleAssistantOpenChange = useCallback((open: boolean) => {
    if (open) {
      if (!assistantScrollRef.current) assistantScrollRef.current = window.scrollY;
      setAssistantOpen(true);
      return;
    }
    setAssistantOpen(false);
    const scrollTop = assistantScrollRef.current;
    requestAnimationFrame(() => {
      window.scrollTo(0, scrollTop);
    });
  }, []);
  const [wedding, setWedding] = useState<WeddingDTO | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [myRoleLabel, setMyRoleLabel] = useState<"Owner" | "Co-Admin">("Owner");
  const [guests, setGuests] = useState<GuestDTO[]>([]);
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
  const [hostApprovalAlerts, setHostApprovalAlerts] = useState({ phone: "", optedIn: false });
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
          const query = new URLSearchParams(window.location.search);
          if (query.get("tab") === "guests" && query.get("filter") === "waiting") {
            setRosterFilter("waiting");
            setActiveTab("guests");
          } else {
            setActiveTab("feed");
          }
        }
      }
      setIsOwner(Boolean(data.isOwner));
      if (data.hostApprovalAlerts) setHostApprovalAlerts(data.hostApprovalAlerts);
      setMyRoleLabel(data.detailedRole === "co_admin" ? "Co-Admin" : "Owner");
      setGuests(data.guests || []);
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
          ...(isOwner ? { hostApprovalAlerts } : {}),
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

  const scopedGuests = guests;
  const conflictGuests = scopedGuests.filter((g) => Boolean(g.hasConflict && g.conflict));
  const remainingGuestsCount = scopedGuests.filter(
    (g) => guestInvitationStage(g) === "remaining"
  ).length;

  const stats = {
    total: scopedGuests.length,
    yes: scopedGuests.filter((g) => g.rsvpStatus === "yes").length,
    maybe: scopedGuests.filter((g) => g.rsvpStatus === "maybe").length,
    no: scopedGuests.filter((g) => g.rsvpStatus === "no").length,
    pending: scopedGuests.filter((g) => g.rsvpStatus === "pending").length,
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
    <div className={`event-workspace mood-${wedding.moodTheme} mx-auto max-w-6xl px-4 pt-5 sm:py-8 space-y-5 pb-8`}>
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
      <ChatBot
        weddingId={wedding.id}
        mobileOpen={assistantOpen}
        onMobileOpenChange={handleAssistantOpenChange}
        onNavigateTab={(tab) => {
          if (isVisibleHostTab(tab)) {
            handleMobileTabSelect(tab as HostTab);
          }
        }}
      />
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

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-emerald-100 pt-2 text-xs text-stone-700">
          <span><strong className="text-emerald-900">{stats.sharedOrMore}</strong> invited</span>
          <span><strong className="text-emerald-900">{stats.yes}</strong> coming</span>
        </div>
      <MobileEventNav
        active={activeTab}
        ready={!missingEventDetails(wedding).length}
        onSelect={handleMobileTabSelect}
        assistantOpen={assistantOpen}
        onAssistantOpen={openAssistant}
        assistantAvailable={Boolean(user && wedding)}
      />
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
                onClick={() => { if (t.id === "guests") setRosterFilter("all"); setActiveTab(t.id); }}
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

      {activeTab !== "guests" && !missingEventDetails(wedding).length && <div className="hidden sm:block"><GuestJoiningRequests onReview={() => { setRosterFilter("waiting"); setActiveTab("guests"); }} eventId={wedding.id} onChanged={async()=>{await loadWorkspace(true);await refreshAuth(true);}}/></div>}
      <div className="space-y-5">
      {(activeTab === "guests" || activeTab === "share") && (
        <div aria-label="Guest summary" className="flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-stone-700">
          {[
            { label: "Guests", count: stats.total },
            { label: "Invited", count: stats.sharedOrMore },
            { label: "Coming", count: stats.yes },
            { label: "Maybe", count: stats.maybe },
            { label: "No", count: stats.no },
            { label: "RSVP pending", count: stats.pending },
          ].map(item => <span key={item.label}><strong className="text-emerald-900">{item.count}</strong> {item.label}</span>)}
        </div>
      )}
      {activeTab === "feed" && <CelebrationSocialHub slugOrId={wedding.id} embedded onPendingCountChange={setPendingFeedCount} />}
      {activeTab === "setup" && <EventSetupForm key={wedding.id} wedding={wedding} onNext={() => setActiveTab("share")} onInvite={() => setActiveTab("guests")} onSaved={syncUpdatedWedding} />}
      {activeTab !== "setup" && missingEventDetails(wedding).length > 0 && <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 text-sm">Complete the couple’s names, event details and overall invitation card before inviting contacts. <button onClick={()=>setActiveTab("setup")} className="underline font-semibold">Complete event details</button></div>}

      {/* TAB 1: SHARE INVITATION LINK */}
      {activeTab === "guests" && !missingEventDetails(wedding).length && (
        <div className="space-y-4"><ShareInvitationLink wedding={wedding} compact /><GuestRoster eventId={wedding.id} initialFilter={rosterFilter} onChanged={async()=>{await loadWorkspace(true);await refreshAuth(true);}} /></div>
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

            {isOwner && <HostApprovalAlertFields value={hostApprovalAlerts} onChange={setHostApprovalAlerts} disabled={savingDetails} />}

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
