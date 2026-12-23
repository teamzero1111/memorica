"use client";

import HostApprovalAlertFields from "@/components/guests/HostApprovalAlertFields";
import { guestRsvpLabel } from "@/lib/guest-access";
import { AVAILABLE_EVENT_TYPES, missingEventDetails } from "@/lib/event-setup";
import { formatCountdownLabel } from "@/lib/format";
import DateInput from "@/components/DateInput";
import PublicLanding from "@/components/PublicLanding";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { groupHostedEvents } from "@/lib/event-status";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  encodeUserHintHeader,
  formatWeddingDateRange,
} from "@/lib/types";
import {
  ArrowRight,
  BookUser,
  Calendar,
  CheckCircle2,
  Heart,
  MapPin,
  Plus,
  Sparkles,
} from "lucide-react";
import ChatBot from "@/components/ChatBot";

export default function HomePage() {
  const router = useRouter();
  const {
    user,
    hostedWeddings,
    invitedWeddings,
    loading,
    openAuthModal,
    refreshAuth,
  } = useAuth();

  const [dashboardView, setDashboardView] = useState("ongoing");
  const [userPickedView, setUserPickedView] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [eventType, setEventType] = useState("Wedding");
  const [otherEventType, setOtherEventType] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [date, setDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [venue, setVenue] = useState("");
  const [hostApprovalAlerts, setHostApprovalAlerts] = useState({ phone: "", optedIn: true });
  const enablingApprovalAlerts = hostApprovalAlerts.optedIn && Boolean(hostApprovalAlerts.phone.trim());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Host Onboarding / Profile Verification State
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profilePhoto, setProfilePhoto] = useState<string | null | undefined>(undefined);
  const [photoReading, setPhotoReading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (user && !editingProfile) { setProfileName(user.name); setProfilePhone(user.phone || ""); }
  }, [user, editingProfile]);
  const eventGroups = groupHostedEvents(hostedWeddings);

  useEffect(() => {
    if (userPickedView || loading) return;
    if (new URLSearchParams(window.location.search).get("view") === "invited") { setDashboardView("invited"); setUserPickedView(true); return; }
    const ongoing = eventGroups.find((g) => g.id === "ongoing")?.events.length || 0;
    const upcoming = eventGroups.find((g) => g.id === "upcoming")?.events.length || 0;
    const past = eventGroups.find((g) => g.id === "past")?.events.length || 0;
    if (ongoing > 0) setDashboardView("ongoing");
    else if (upcoming > 0) setDashboardView("upcoming");
    else if (invitedWeddings.length > 0) setDashboardView("invited");
    else if (past > 0) setDashboardView("past");
  }, [hostedWeddings.length, invitedWeddings.length, loading, userPickedView]);
  async function choosePhoto(file?: File) {
    if (!file) return;
    setPhotoReading(true); setProfileError(null);
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error("Choose a JPG, PNG or WebP photo under 10 MB.");
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 320;
      const context = canvas.getContext("2d"); if (!context) throw new Error("Could not prepare this photo.");
      const side = Math.min(bitmap.width, bitmap.height);
      context.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 320, 320);
      bitmap.close(); setProfilePhoto(canvas.toDataURL("image/jpeg", 0.85));
    } catch (error) { setProfileError(error instanceof Error ? error.message : "Could not read this photo."); }
    finally {setPhotoReading(false);}
  }

  const handleCreateWedding = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const startObj = new Date(date);
      const endObj = new Date(endDate);
      if (isNaN(startObj.getTime()) || isNaN(endObj.getTime())) {
        throw new Error(
          "Please select both start (From) and end (To) date."
        );
      }
      if (endObj.getTime() < startObj.getTime()) {
        throw new Error(
          "The end date (To) must be on or after the start date (From)."
        );
      }

      const res = await fetch("/api/weddings", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({
          eventType,
          otherEventType: eventType === "Other" ? otherEventType : undefined,
          moodTheme: "emerald",
          eventTitle,
          date: startObj.toISOString(),
          endDate: endObj.toISOString(),
          venue,
          hostApprovalAlerts: { ...hostApprovalAlerts, optedIn: enablingApprovalAlerts },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create event");
      }
      await refreshAuth();
      setCreateModalOpen(false);
      sessionStorage.setItem(`memorica-created-${data.wedding.id}`, "true");
      router.push(`/host/weddings/${data.wedding.id}`);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Could not create event"
      );
    } finally {
      setCreating(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileError(null);
    try {
      const res = await fetch("/api/auth/session", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({
          profilePhoto,
          name: profileName,
          phone: profilePhone,
          onboardingCompleted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update profile");
      }
      await refreshAuth();
      setEditingProfile(false);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Failed to save profile"
      );
    } finally {
      setProfileSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-20 text-center space-y-3">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-rose-200 border-t-rose-700" />
        <p className="text-sm text-stone-500">Loading your workspace...</p>
      </div>
    );
  }

  if (!user) return <PublicLanding />;

  // Authenticated User Dashboard (Host & Guest)
  return (
    <div className="celebration-dashboard mx-auto max-w-6xl px-4 py-5 sm:py-8 space-y-6">
      {/* Host Onboarding / Profile Completion Banner */}
      {(!user.onboardingCompleted || editingProfile) && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                {user.onboardingCompleted ? "Your account" : "Account Onboarding & Profile Verification"}
              </span>
              <h2 className="font-serif text-xl font-bold text-stone-900 mt-0.5">
                {user.onboardingCompleted ? "Edit your profile" : "Complete Your Host & Guest Profile"}
              </h2>
              <p className="text-xs text-stone-600">
                Confirm your display name and profile photo so your
                hosted events and any guest invitations link automatically.
              </p>
            </div>
            {user.onboardingCompleted && (
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="text-xs text-stone-500 hover:text-stone-800"
              >
                Cancel
              </button>
            )}
          </div>

          {profileError && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
              {profileError}
            </div>
          )}

          <form
            onSubmit={handleSaveProfile}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div className="sm:col-span-3 flex flex-wrap items-center gap-4">
              <div className="h-20 w-20 overflow-hidden rounded-full bg-rose-100 flex items-center justify-center text-2xl font-bold text-rose-800">
                {(profilePhoto === undefined ? user.avatarUrl : profilePhoto) ? <img src={(profilePhoto === undefined ? user.avatarUrl : profilePhoto)!} alt="Profile photo preview" className="h-full w-full object-cover" /> : user.name.charAt(0).toUpperCase()}
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-semibold">Profile picture<input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoReading || profileSaving} onChange={e=>{void choosePhoto(e.target.files?.[0]); e.target.value="";}} className="block mt-2 text-xs"/></label>
                <p className="text-xs text-stone-500">JPG, PNG or WebP · up to 10 MB · cropped to a square</p>
                <button type="button" onClick={()=>setProfilePhoto(null)} className="text-xs text-rose-700 underline">Remove photo</button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Your Full Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Arjun Kapoor"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Linked Phone Number
              </label>
              <input
                type="tel"
                disabled
                title="Phone linking requires ownership verification"
                placeholder="Not linked"
                value={profilePhone}
                onChange={(e) => setProfilePhone(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={profileSaving || photoReading}
              className="rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50 transition"
            >
              {profileSaving ? "Saving..." : user.onboardingCompleted ? "Save profile" : "Save & Complete Onboarding"}
            </button>
          </form>
        </div>
      )}

      {user.onboardingCompleted && !editingProfile && <section className="dashboard-welcome flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-white bg-rose-100 font-serif text-xl text-rose-800 shadow-sm">{user.avatarUrl ? <img src={user.avatarUrl} alt="Your profile" className="h-full w-full rounded-full object-cover"/> : user.name.charAt(0).toUpperCase()}</div>
            <div className="min-w-0"><p className="text-xs text-rose-700">A little planning. A lot of memories.</p><h1 className="font-serif text-2xl sm:text-3xl truncate">Hello, {user.name.split(" ")[0]}</h1></div>
          </div>
          <button type="button" onClick={()=>{setProfilePhoto(undefined);setProfileError(null);setProfileName(user.name);setProfilePhone(user.phone || "");setEditingProfile(true);}} className="dashboard-edit-profile mt-4 inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-rose-800 underline underline-offset-4">Edit profile <CheckCircle2 size={14}/><span className="font-normal text-stone-500 no-underline">Verified account</span></button>
        </div>
        <img
          src="/illustrations/invite-envelope.jpg"
          alt=""
          aria-hidden="true"
          className="hidden sm:block h-28 w-auto shrink-0 object-contain mix-blend-multiply"
        />
      </section>}
      <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-700">YOUR MEMORIES START HERE</p><h2 className="font-serif text-2xl sm:text-3xl">My celebrations</h2></div><button type="button" onClick={()=>setCreateModalOpen(true)} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm"><Plus size={17}/>Create event</button></div>
      <div role="group" aria-label="Event groups" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...eventGroups.map(group=>({id:group.id,title:group.id==='past'?'Previously hosted':group.id==='ongoing'?'Ongoing':'Upcoming',count:group.events.length,icon:group.id==='ongoing'?Sparkles:group.id==='upcoming'?Calendar:Heart})),{id:'invited',title:'Invited to',count:invitedWeddings.length,icon:BookUser}].map(group=>{const Icon=group.icon;return <button type="button" key={group.id} aria-pressed={dashboardView===group.id} onClick={()=>{setUserPickedView(true);setDashboardView(group.id);}} className={`event-widget ${dashboardView===group.id?'is-active':''}`}><div className="flex items-center justify-between"><span className="widget-icon"><Icon size={19}/></span><span className="font-serif text-3xl">{group.count}</span></div><span className="mt-3 block text-sm font-semibold">{group.title}</span><span className="mt-0.5 block text-[11px] opacity-75">{group.id==='ongoing'?'Happening now':group.id==='upcoming'?'Looking forward':group.id==='past'?'Memories to revisit':'You’re on the guest list'}</span></button>})}
      </div>
      <section aria-live="polite" className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-serif text-xl">{dashboardView==='invited'?'Your invitations':eventGroups.find(group=>group.id===dashboardView)?.title}</h2><span className="text-xs text-stone-500">{dashboardView==='invited'?invitedWeddings.length:eventGroups.find(group=>group.id===dashboardView)?.events.length} events</span></div>
        {dashboardView === "invited" ? (
          invitedWeddings.length ? (
            invitedWeddings.map((w) => (
              <article
                key={w.id}
                className={`celebration-card relative focus-within:ring-2 focus-within:ring-emerald-700 mood-${w.moodTheme || "emerald"}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-rose-700">
                  <span>
                    {w.myRsvpStatus === "pending" ? "You’re invited" : `RSVP saved · ${guestRsvpLabel(w.myRsvpStatus)}`}
                  </span>
                  {w.canAccessFamily && (
                    <span className="rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-amber-900">
                      Close Family
                    </span>
                  )}
                  <span className="ml-auto rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-800">
                    {formatCountdownLabel(w.date, w.endDate)}
                  </span>
                </div>
                <h3 className="font-serif text-2xl mt-2">
                  <Link href={w.canAccessSocial ? `/events/${w.slug}/social` : w.myInviteToken ? `/invite/${w.slug}?guest=${w.myInviteToken}` : `/invite/${w.slug}`} aria-label={`Open ${w.eventTitle}`} className="after:absolute after:inset-0 after:rounded-3xl focus:outline-none">
                    {w.coupleNames || w.eventTitle}
                  </Link>
                </h3>
                {w.coupleNames && (
                  <p className="text-xs text-stone-500 mt-0.5">{w.eventTitle}</p>
                )}
                <p className="text-sm text-stone-500 mt-2">
                  {formatWeddingDateRange(w.date, w.endDate)} · {w.venue}
                </p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Link
                    className="card-secondary relative z-10"
                    href={
                      w.myInviteToken
                        ? `/invite/${w.slug}?guest=${w.myInviteToken}`
                        : `/invite/${w.slug}`
                    }
                  >
                    Invitation &amp; RSVP
                  </Link>
                </div>
              </article>
            ))
          ) : (
            <div className="celebration-empty">
              <img
                src="/illustrations/invite-envelope.jpg"
                alt="Festive celebration invitation envelope with marigolds and glowing brass diya"
                className="mx-auto mb-3 h-36 w-auto object-contain mix-blend-multiply"
              />
              <h3>Your next invitation awaits</h3>
              <p>Events you’re invited to will appear here.</p>
            </div>
          )
        ) : (
          (() => {
            const group = eventGroups.find(
              (item) => item.id === dashboardView
            )!;
            return group.events.length ? (
              group.events.map((w) => {
                const remainingSetup = missingEventDetails(w);
                const invitedCount = w.stats.invitedCount ?? 0;
                const remainingGuests =
                  w.stats.remainingCount ??
                  Math.max(0, w.stats.totalGuests - invitedCount);
                return (
                  <article
                    key={w.id}
                    className={`celebration-card managed-event-card mood-${w.moodTheme || "emerald"}`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-rose-700">
                      <Heart size={12} />
                      <span>
                        {w.eventType} ·{" "}
                        {w.myRole === "co_admin" ? "Co-Admin" : "Owner"}
                      </span>
                      <span className="ml-auto rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-sm font-bold normal-case tracking-normal text-amber-900 sm:ml-0 sm:text-[10px]">
                        {formatCountdownLabel(w.date, w.endDate)}
                      </span>
                      <span className="ml-auto hidden rounded-full bg-rose-50 px-2.5 py-0.5 sm:inline">
                        {remainingSetup.length
                          ? "Setup in progress"
                          : group.id === "past"
                          ? "Memories saved"
                          : "Ready to celebrate"}
                      </span>
                    </div>
                    <h3 className="font-serif mt-2 text-xl sm:mt-3 sm:text-3xl">
                      {w.coupleNames || w.eventTitle}
                    </h3>
                    {w.coupleNames && (
                      <p className="text-xs text-stone-500 mt-1">
                        {w.eventTitle}
                      </p>
                    )}
                    <div className="mt-4 hidden space-y-2 text-sm text-stone-600 sm:block">
                      <p className="flex items-start gap-2">
                        <Calendar
                          size={16}
                          className="shrink-0 text-rose-600 mt-0.5"
                        />
                        {formatWeddingDateRange(w.date, w.endDate)}
                      </p>
                      <p className="flex items-start gap-2">
                        <MapPin
                          size={16}
                          className="shrink-0 text-rose-600 mt-0.5"
                        />
                        {w.venue}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 sm:mt-4 sm:border-t sm:border-rose-100 sm:pt-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                      <span className="hidden font-semibold text-stone-800 sm:inline">
                        {w.stats.totalGuests} guests
                      </span>
                      <span className="hidden text-emerald-700 sm:inline">
                        {invitedCount} invited
                      </span>
                      {remainingGuests > 0 && (
                        <span className="hidden font-semibold text-amber-800 sm:inline">
                          {remainingGuests} remaining
                        </span>
                      )}
                      <span className="font-semibold text-emerald-900">{w.stats.yesCount} {w.stats.yesCount === 1 ? "guest" : "guests"} attending</span>
                      {w.stats.conflictCount > 0 && (
                        <span className="hidden text-amber-700 font-semibold sm:inline">
                          · {w.stats.conflictCount} conflicts
                        </span>
                      )}
                      </div>
                      <Link
                        className="card-primary ml-auto"
                        href={`/host/weddings/${w.id}`}
                      >
                        {remainingSetup.length
                          ? "Continue setup"
                          : "Manage event"}
                        <ArrowRight size={16} />
                      </Link>

                    </div>
                  </article>
                );
              })
            ) : (
              <div className="celebration-empty">
                <img
                  src="/illustrations/social-memories.jpg"
                  alt="Friends and family celebration photo collage with sparklers and fairy lights"
                  className="mx-auto mb-3 h-36 w-auto object-contain mix-blend-multiply"
                />
                <h3>
                  {group.id === "ongoing"
                    ? "A little quiet, for now"
                    : group.id === "upcoming"
                    ? "Something lovely to look forward to"
                    : "Beautiful memories belong here"}
                </h3>
                <p>
                  {group.id === "past"
                    ? "Your hosted celebrations will be saved here."
                    : "Start planning your next celebration."}
                </p>
                <button
                  type="button"
                  className="card-primary mx-auto mt-4"
                  onClick={() => setCreateModalOpen(true)}
                >
                  <Plus size={16} />
                  Create an event
                </button>
              </div>
            );
          })()
        )}
      </section>

      {/* Create Event Modal */}
      {createModalOpen && (
        <div className="sheet-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/40 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="sheet-panel w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#ffffff] p-5 sm:p-6 shadow-2xl border border-rose-100 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h3 className="font-serif text-xl font-bold text-stone-900">
                  Create an Event
                </h3>
                <p className="text-xs text-stone-500">
                  Enter your celebration schedule and venue details
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg px-2 py-1 text-xs text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                ✕
              </button>
            </div>

            {createError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateWedding} className="space-y-3.5">
              <label className="block text-xs font-semibold text-stone-700">Occasion / Event Type *
                <select value={eventType} onChange={e => setEventType(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 p-3 bg-white">
                  {AVAILABLE_EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </label>

              <p className="text-xs text-stone-500">Step 1 of 2 · Create your event, then complete its details and invitation.</p>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Event Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mohit Weds Reena"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    From (Start Date) *
                  </label>
                  <DateInput
                    type="date"
                    required
                    value={date}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDate(val);
                      if (val && (!endDate || endDate < val)) {
                        setEndDate(val);
                      }
                    }}
                    className="block w-full max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    To (End Date) *
                  </label>
                  <DateInput
                    type="date"
                    required
                    min={date || undefined}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="block w-full max-w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-rose-600 focus:outline-none"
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
                  placeholder="e.g. The Oberoi Udaivilas, Udaipur"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-rose-600 focus:outline-none"
                />
              </div>

              <HostApprovalAlertFields forNewEvent value={hostApprovalAlerts} onChange={setHostApprovalAlerts} disabled={creating} />

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-xl bg-rose-700 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50"
                >
                  {creating ? "Creating..." : enablingApprovalAlerts ? "Create event & enable alerts" : "Create Event"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ChatBot
        weddingId={hostedWeddings[0]?.id}
        hostedEvents={hostedWeddings.map((event) => ({ id: event.id, eventTitle: event.eventTitle, eventType: event.eventType }))}
        onCreateEvent={() => setCreateModalOpen(true)}
        onOpenEvent={(eventId) => router.push(`/host/weddings/${eventId}`)}
      />
    </div>
  );
}
