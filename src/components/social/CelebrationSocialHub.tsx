"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  Check,
  Clock3,
  ImagePlus,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { SOCIAL_REACTIONS, formatCountdownLabel } from "@/lib/format";
import {
  SocialPostDTO,
  WeddingDTO,
  encodeUserHintHeader,
  formatWeddingDateRange,
} from "@/lib/types";

interface HubData {
  wedding: WeddingDTO;
  canManage: boolean;
  posts: SocialPostDTO[];
  pendingPosts?: SocialPostDTO[];
  subEvents?: { id: string; name: string }[];
  broadcast?: { templateConfigured: boolean; recipientCount: number } | null;
  pendingSubmission?: boolean;
}

type CeremonyFilter = "all" | "overall" | string;

export default function CelebrationSocialHub({
  slugOrId,
  embedded = false,
  onPendingCountChange,
}: {
  slugOrId: string;
  embedded?: boolean;
  onPendingCountChange?: (count: number) => void;
}) {
  const { user, openAuthModal } = useAuth();
  const [wedding, setWedding] = useState<WeddingDTO | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [posts, setPosts] = useState<SocialPostDTO[]>([]);
  const [pendingPosts, setPendingPosts] = useState<SocialPostDTO[]>([]);
  const [subEvents, setSubEvents] = useState<{ id: string; name: string }[]>([]);
  const [broadcast, setBroadcast] = useState<{
    templateConfigured: boolean;
    recipientCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [ceremonyFilter, setCeremonyFilter] = useState<CeremonyFilter>("all");
  const [composerMode, setComposerMode] = useState<"post" | "announcement">("post");
  const [postKind, setPostKind] = useState<"moment" | "wish" | "plan">("moment");
  const [postContent, setPostContent] = useState("");
  const [postMediaId, setPostMediaId] = useState<string | null>(null);
  const [postSubEventId, setPostSubEventId] = useState("");
  const [announcePinned, setAnnouncePinned] = useState(false);
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  const applyHubData = useCallback((data: HubData) => {
    setWedding(data.wedding);
    setCanManage(Boolean(data.canManage));
    setPosts(data.posts || []);
    setPendingPosts(data.pendingPosts || []);
    setSubEvents(data.subEvents || []);
    setBroadcast(data.broadcast || null);
  }, []);

  const load = useCallback(
    async (filter: CeremonyFilter = ceremonyFilter) => {
      setLoading(true);
      setErrorCode(null);
      setErrorMessage(null);
      try {
        const query =
          filter === "all"
            ? ""
            : `?subEventId=${encodeURIComponent(filter === "overall" ? "overall" : filter)}`;
        const res = await fetch(`/api/weddings/${slugOrId}/social${query}`, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorCode(data.code || (res.status === 401 ? "AUTH_REQUIRED" : "ERROR"));
          setErrorMessage(data.error || "Unable to open celebration feed.");
          return;
        }
        applyHubData(data);
      } catch {
        setErrorCode("ERROR");
        setErrorMessage("Failed to load celebration feed.");
      } finally {
        setLoading(false);
      }
    },
    [slugOrId, user, applyHubData, ceremonyFilter]
  );

  useEffect(() => {
    load("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugOrId, user?.id]);

  useEffect(() => {
    onPendingCountChange?.(pendingPosts.length);
  }, [pendingPosts.length, onPendingCountChange]);

  async function uploadImage(file: File): Promise<string> {
    if (!wedding) throw new Error("Event not loaded.");
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/weddings/${wedding.id}/media?scope=social`, {
      method: "POST",
      credentials: "same-origin",
      headers: { ...encodeUserHintHeader(user) },
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as {
      asset?: { id: string };
      error?: string;
    };
    if (!res.ok || !data.asset) {
      throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
    }
    return data.asset.id;
  }

  async function handlePostPhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingMedia(true);
    setNotice("");
    try {
      const id = await uploadImage(file);
      setPostMediaId(id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not upload photo.");
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!wedding || submitting) return;
    const isAnnouncement = canManage && composerMode === "announcement";
    if (!postContent.trim() && (isAnnouncement || !postMediaId)) return;
    setSubmitting(true);
    setNotice("");
    try {
      if (isAnnouncement) {
        const res = await fetch(`/api/weddings/${wedding.id}/updates`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...encodeUserHintHeader(user),
          },
          body: JSON.stringify({
            textContent: postContent,
            subEventId: postSubEventId || null,
            isPinned: announcePinned,
            notifyWhatsApp,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not publish announcement.");
        setPostContent("");
        setAnnouncePinned(false);
        setNotifyWhatsApp(false);
        const b = data.broadcast as
          | { status: string; attempted?: number; accepted?: number; reason?: string }
          | undefined;
        if (b?.status === "sent") {
          setNotice(
            `Announcement posted to the feed. WhatsApp update sent to ${b.accepted ?? 0} of ${b.attempted ?? 0} guests.`
          );
        } else if (b?.status === "skipped" && b.reason === "template_not_configured") {
          setNotice(
            "Announcement posted to the feed. WhatsApp alerts aren't configured yet, so no messages were sent."
          );
        } else if (b?.status === "skipped" && b.reason === "no_recipients") {
          setNotice(
            "Announcement posted to the feed. No invited guests have a WhatsApp number on file yet."
          );
        } else {
          setNotice("Announcement posted to the celebration feed!");
        }
        await load(ceremonyFilter);
      } else {
        const res = await fetch(`/api/weddings/${wedding.id}/social`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...encodeUserHintHeader(user),
          },
          body: JSON.stringify({
            kind: postMediaId ? "photo" : postKind,
            content: postContent,
            mediaAssetId: postMediaId,
            subEventId: postSubEventId || null,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as HubData & { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not share moment.");
        applyHubData(data);
        setPostContent("");
        setPostMediaId(null);
        if (data.pendingSubmission) {
          setNotice(
            "Thank you! Your post was sent to the host and will appear here once approved."
          );
        } else {
          setNotice("Posted to the celebration wall!");
        }
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to publish post.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReact(postId: string, emoji: string) {
    if (!wedding) return;
    const res = await fetch(`/api/weddings/${wedding.id}/social`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...encodeUserHintHeader(user),
      },
      body: JSON.stringify({ action: "react", postId, emoji }),
    });
    if (res.ok) {
      const data = await res.json();
      applyHubData(data);
    }
  }

  async function handleComment(postId: string) {
    if (!wedding) return;
    const content = (commentDrafts[postId] || "").trim();
    if (!content) return;
    const res = await fetch(`/api/weddings/${wedding.id}/social`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...encodeUserHintHeader(user),
      },
      body: JSON.stringify({ action: "comment", postId, content }),
    });
    if (res.ok) {
      const data = await res.json();
      applyHubData(data);
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
    }
  }

  async function handleDeletePost(postId: string) {
    if (!wedding) return;
    const res = await fetch(
      `/api/weddings/${wedding.id}/social?postId=${encodeURIComponent(postId)}`,
      {
        method: "DELETE",
        credentials: "same-origin",
        headers: { ...encodeUserHintHeader(user) },
      }
    );
    if (res.ok) {
      const data = await res.json();
      applyHubData(data);
    }
  }

  async function handleModerate(postId: string, decision: "approve" | "reject") {
    if (!wedding || moderatingId) return;
    setModeratingId(postId);
    setNotice("");
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/social`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({ action: "moderate", postId, decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not update this post.");
      applyHubData(data);
      setNotice(
        decision === "approve"
          ? "Post approved and now visible in the feed."
          : "Post rejected and hidden from the feed."
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update this post.");
    } finally {
      setModeratingId(null);
    }
  }

  function selectCeremonyFilter(next: CeremonyFilter) {
    setCeremonyFilter(next);
    void load(next);
  }

  if (loading && !wedding) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center space-y-3">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-rose-200 border-t-rose-700" />
        <p className="text-sm text-stone-500">Opening celebration feed...</p>
      </div>
    );
  }

  if (errorCode || !wedding) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="rounded-3xl border border-stone-200 bg-white p-7 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">
            {errorCode === "AUTH_REQUIRED"
              ? "Sign In to Join the Celebration"
              : errorCode === "WHATSAPP_NUMBER_REQUIRED"
              ? "One Quick Step to Join the Feed"
              : "Invited Guests Only"}
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            {errorCode === "WHATSAPP_NUMBER_REQUIRED"
              ? "Add your WhatsApp number so we can send RSVP confirmations and celebration updates. Use the prompt shown on your screen, then come back to the feed."
              : errorMessage ||
                "Continue with Google to access your invitation, post moments, and share photos."}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            {errorCode === "AUTH_REQUIRED" && (
              <button
                type="button"
                onClick={() =>
                  openAuthModal({
                    title: "Verify Your Invitation",
                    subtitle:
                      "Sign in with the Google account you were invited with.",
                  })
                }
                className="rounded-xl bg-rose-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                Sign In / Verify Account
              </button>
            )}
            {errorCode === "WHATSAPP_NUMBER_REQUIRED" && (
              <button
                type="button"
                onClick={() => void load(ceremonyFilter)}
                className="rounded-xl bg-rose-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                I&apos;ve Added My Number — Retry
              </button>
            )}
            <Link
              href={`/invite/${slugOrId}`}
              className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Open Invitation &amp; RSVP
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isAnnouncementComposer = canManage && composerMode === "announcement";
  const broadcastReady = Boolean(broadcast?.templateConfigured);

  return (
    <div className={`mood-${wedding.moodTheme} ${embedded ? "space-y-5" : "mx-auto max-w-4xl px-4 py-6 sm:py-8 space-y-6"}`}>
      {!embedded && (
        <section className="mood-hero rounded-3xl p-6 sm:p-8 shadow-lg space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-amber-200">
              <Sparkles className="h-3.5 w-3.5" />
              Celebration Feed
            </span>
            <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-semibold text-white">
              {formatCountdownLabel(wedding.date, wedding.endDate)}
            </span>
          </div>

          <div className="space-y-1">
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight">
              {wedding.coupleNames || wedding.eventTitle}
            </h1>
            {wedding.coupleNames && (
              <p className="text-sm sm:text-base text-white/85">{wedding.eventTitle}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-white/90">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-amber-300" />
              {formatWeddingDateRange(wedding.date, wedding.endDate)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-amber-300" />
              {wedding.venue}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <Link
              href={`/invite/${wedding.slug}`}
              className="rounded-xl bg-white/15 border border-white/25 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              Invitation &amp; Update RSVP
            </Link>
            {canManage && (
              <Link
                href={`/host/weddings/${wedding.id}`}
                className="rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-stone-900 hover:bg-stone-100"
              >
                Organizer Dashboard →
              </Link>
            )}
          </div>
        </section>
      )}

      {notice && (
        <p role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </p>
      )}

      {canManage && pendingPosts.length > 0 && (
        <section aria-label="Posts awaiting approval" className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-4 sm:p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <Clock3 className="h-4 w-4 text-amber-700" />
            Awaiting your approval ({pendingPosts.length})
          </h2>
          <p className="text-xs text-stone-600">
            Guest posts appear in the feed only after you approve them. Rejected posts stay hidden.
          </p>
          <div className="space-y-3">
            {pendingPosts.map((post) => (
              <article key={post.id} className="rounded-xl border border-stone-200 bg-white p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-900">{post.authorName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                    <Clock3 className="h-3 w-3" /> Pending
                  </span>
                </div>
                {post.subEventName && (
                  <span className="inline-block rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-800">
                    {post.subEventName}
                  </span>
                )}
                <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">{post.content}</p>
                {post.mediaAssetId && (
                  <img
                    src={`/api/media/${post.mediaAssetId}`}
                    alt="Guest celebration photo awaiting approval"
                    className="max-h-56 w-full rounded-xl object-contain bg-stone-50 border border-stone-100"
                  />
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={moderatingId === post.id}
                    onClick={() => handleModerate(post.id, "approve")}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    disabled={moderatingId === post.id}
                    onClick={() => handleModerate(post.id, "reject")}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <form
        onSubmit={handleCreatePost}
        className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5 shadow-sm space-y-3"
      >
        {canManage && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Post type">
            <button
              type="button"
              onClick={() => setComposerMode("post")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                composerMode === "post" ? "mood-button" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              <Send className="h-3.5 w-3.5" /> Share a Post
            </button>
            <button
              type="button"
              onClick={() => setComposerMode("announcement")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                composerMode === "announcement" ? "mood-button" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" /> Post an Announcement
            </button>
          </div>
        )}

        {!isAnnouncementComposer && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "moment", label: "✨ Share a Moment" },
                { id: "wish", label: "💐 Blessings & Wishes" },
                { id: "plan", label: "✈️ Coordinate Travel / Outfits" },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setPostKind(k.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  postKind === k.id
                    ? "mood-button"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}

        <textarea
          rows={3}
          value={postContent}
          onChange={(e) => setPostContent(e.target.value)}
          placeholder={
            isAnnouncementComposer
              ? "Announce ceremony timings, venue changes, or anything guests should know..."
              : postKind === "wish"
              ? "Send your warmest blessings to the couple..."
              : postKind === "plan"
              ? "e.g. Landing in Udaipur on Dec 1 at 11 AM — anyone sharing a cab from the airport?"
              : "Share excitement, outfit teasers, dance practice updates, or memories..."
          }
          className="w-full rounded-xl border border-stone-300 bg-white p-3 text-sm focus:border-rose-600 focus:outline-none"
        />

        {postMediaId && !isAnnouncementComposer && (
          <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-stone-50">
            <img
              src={`/api/media/${postMediaId}`}
              alt="Attached celebration photo"
              className="max-h-64 w-full object-contain"
            />
            <button
              type="button"
              onClick={() => setPostMediaId(null)}
              className="absolute top-2 right-2 rounded-full bg-stone-900/75 px-3 py-1 text-xs font-semibold text-white"
            >
              Remove photo
            </button>
          </div>
        )}

        {subEvents.length > 0 && (
          <label className="block text-xs font-semibold text-stone-700">
            Celebration
            <select
              value={postSubEventId}
              onChange={(e) => setPostSubEventId(e.target.value)}
              className="mt-1 w-full min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm sm:max-w-xs"
            >
              <option value="">Whole celebration</option>
              {subEvents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {isAnnouncementComposer && (
          <div className="space-y-2 rounded-xl bg-stone-50 border border-stone-200 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={announcePinned}
                onChange={(e) => setAnnouncePinned(e.target.checked)}
                className="h-4 w-4 accent-rose-700"
              />
              Pin this announcement at the top of the feed
            </label>
            <label className="flex items-start gap-2 text-xs font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={notifyWhatsApp}
                disabled={!broadcastReady}
                onChange={(e) => setNotifyWhatsApp(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-700 disabled:opacity-40"
              />
              <span>
                Also notify invited guests on WhatsApp
                <span className="block font-normal text-stone-500">
                  {broadcastReady
                    ? `Sends to ${broadcast?.recipientCount ?? 0} invited guest(s) with a WhatsApp number on file.`
                    : "WhatsApp update alerts aren't configured yet — the announcement will still appear in the feed."}
                </span>
              </span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {!isAnnouncementComposer ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100">
              <ImagePlus className="h-4 w-4 text-rose-700" />
              {uploadingMedia ? "Uploading..." : "Add Photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={uploadingMedia || submitting}
                onChange={handlePostPhotoSelect}
                className="hidden"
              />
            </label>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              uploadingMedia ||
              (!postContent.trim() && (isAnnouncementComposer || !postMediaId))
            }
            className="mood-button inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold shadow-sm disabled:opacity-40 transition"
          >
            {isAnnouncementComposer ? (
              <Megaphone className="h-3.5 w-3.5" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {submitting
              ? "Posting..."
              : isAnnouncementComposer
              ? "Publish Announcement"
              : canManage
              ? "Post to Celebration"
              : "Send for Approval"}
          </button>
        </div>
        {!canManage && (
          <p className="text-[11px] text-stone-400">
            Your post will appear in the feed once the host approves it.
          </p>
        )}
      </form>

      {subEvents.length > 0 && (
        <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar" role="group" aria-label="Filter feed by celebration">
          {[
            { id: "all" as CeremonyFilter, label: "All celebrations" },
            { id: "overall" as CeremonyFilter, label: "Whole celebration" },
            ...subEvents.map((s) => ({ id: s.id as CeremonyFilter, label: s.name })),
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={ceremonyFilter === chip.id}
              onClick={() => selectCeremonyFilter(chip.id)}
              className={`whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                ceremonyFilter === chip.id
                  ? "bg-stone-900 text-white"
                  : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-50"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}

      {posts.length === 0 ? (
        <div className="celebration-empty">
          <img
            src="/illustrations/social-memories.jpg"
            alt="Joyful friends and family celebration photo frames with sparklers and fairy lights"
            className="mx-auto mb-3 h-40 w-auto object-contain mix-blend-multiply"
          />
          <h3>
            {ceremonyFilter === "all"
              ? "Start the celebration conversation"
              : "Nothing here yet for this celebration"}
          </h3>
          <p>
            {ceremonyFilter === "all"
              ? "Be the first to share a wish, photo, or travel plan with fellow guests."
              : "Posts tagged to this ceremony will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <article
              key={post.id}
              className={`rounded-2xl border bg-white p-4 sm:p-5 shadow-sm space-y-3 ${
                post.kind === "announcement" ? "border-rose-300" : "border-stone-200"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 font-serif text-sm font-bold text-rose-800 overflow-hidden">
                    {post.authorAvatarUrl ? (
                      <img
                        src={post.authorAvatarUrl}
                        alt={post.authorName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      post.authorName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-stone-900">
                        {post.authorName}
                      </span>
                      {post.kind === "announcement" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                          <Megaphone className="h-3 w-3" /> Host announcement
                        </span>
                      ) : (
                        <span className="mood-badge rounded-full px-2 py-0.5 text-[10px] font-bold uppercase">
                          {post.kind}
                        </span>
                      )}
                      {post.subEventName && (
                        <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-800">
                          {post.subEventName}
                        </span>
                      )}
                      {post.status === "pending" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                          <Clock3 className="h-3 w-3" /> Awaiting host approval
                        </span>
                      )}
                      {post.isPinned && (
                        <span className="rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                          Pinned
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-stone-400">
                      {new Date(post.createdAt).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                </div>

                {(post.authorUserId === user?.id || canManage) && (
                  <button
                    type="button"
                    onClick={() => handleDeletePost(post.id)}
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    title="Delete post"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">
                {post.content}
              </p>

              {post.mediaAssetId && (
                <img
                  src={`/api/media/${post.mediaAssetId}`}
                  alt="Celebration moment"
                  className="max-h-96 w-full rounded-2xl object-contain bg-stone-50 border border-stone-100"
                />
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {SOCIAL_REACTIONS.map((r) => {
                  const count = post.reactions[r.id] || 0;
                  const active = post.myReactions.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleReact(post.id, r.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-rose-400 bg-rose-50 text-rose-900"
                          : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                      }`}
                    >
                      <span>{r.symbol}</span>
                      {count > 0 && <span className="tabular-nums">{count}</span>}
                    </button>
                  );
                })}
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-stone-500">
                  <MessageCircle className="h-3.5 w-3.5" />
                  {post.comments.length}
                </span>
              </div>

              {post.comments.length > 0 && (
                <div className="space-y-2 rounded-xl bg-stone-50 p-3">
                  {post.comments.map((c) => (
                    <div key={c.id} className="text-xs leading-relaxed">
                      <span className="font-bold text-stone-900">
                        {c.authorName}:{" "}
                      </span>
                      <span className="text-stone-700">{c.content}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Write a comment..."
                  aria-label="Write a comment"
                  value={commentDrafts[post.id] || ""}
                  onChange={(e) =>
                    setCommentDrafts((prev) => ({
                      ...prev,
                      [post.id]: e.target.value,
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleComment(post.id);
                    }
                  }}
                  className="flex-1 min-h-11 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs focus:border-rose-600 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleComment(post.id)}
                  className="rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800"
                >
                  Comment
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
