"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import PostDeliveryStatus from "./PostDeliveryStatus";
import {
  Calendar,
  Camera,
  Check,
  Clock3,
  Ellipsis,
  ImagePlus,
  Info,
  Video,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  Pin,
  PinOff,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { SOCIAL_REACTIONS, formatCountdownLabel } from "@/lib/format";
import {
  isInvitationVideoFile,
  isInvitationVideoMime,
  MAX_INVITATION_VIDEO_BYTES,
  MAX_UPLOADED_INVITATION_VIDEO_BYTES,
} from "@/lib/invitation-video";
import {
  ALL_INVITATION_GROUPS,
  SocialPostDTO,
  SocialReactionUserDTO,
  WeddingDTO,
  encodeUserHintHeader,
  formatWeddingDateRange,
} from "@/lib/types";

type PostNotificationPreparation = {
  status: "not_requested" | "prepared" | "no_eligible_recipients" | "error";
  kind?: string;
  eligibleCount?: number;
  preparedCount?: number;
  targetPath?: string;
  deliveryEnabled?: boolean;
  immediateDeliveryStarted?: boolean;
  error?: string;
};

interface HubData {
  wedding: WeddingDTO;
  canManage: boolean;
  posts: SocialPostDTO[];
  pendingPosts?: SocialPostDTO[];
  subEvents?: { id: string; name: string }[];
  invitationGroups?: { id: string; name: string; eligibleCount: number }[];
  needsInvitationGroup?: boolean;
  broadcast?: {
    templateConfigured: boolean;
    recipientCount: number;
    eligibleCount?: number;
    deliveryEnabled?: boolean;
    hostUpdateDeliveryEnabled?: boolean;
  } | null;
  pendingSubmission?: boolean;
  notification?: PostNotificationPreparation;
}

function postNotificationNotice(
  publishedMessage: string,
  preparation: PostNotificationPreparation | undefined
): string {
  if (preparation?.status === "prepared") {
    const prepared = preparation.preparedCount ?? 0;
    return preparation.deliveryEnabled
      ? `${publishedMessage} ${prepared} WhatsApp notification${prepared === 1 ? "" : "s"} queued. ${preparation.immediateDeliveryStarted ? "Sending starts now. " : ""}Delivery is confirmed separately.`
      : `${publishedMessage} ${prepared} notification${prepared === 1 ? "" : "s"} saved. WhatsApp delivery is waiting for setup; no messages have been sent.`;
  }
  if (preparation?.status === "no_eligible_recipients") {
    return `${publishedMessage} No guests currently meet the WhatsApp notification rules, so no notifications were prepared.`;
  }
  if (preparation?.status === "error") {
    return `${publishedMessage} WhatsApp notification records could not be prepared. No WhatsApp messages have been sent.`;
  }
  return publishedMessage;
}

type CeremonyFilter = "all" | "overall" | string;

function likerSummary(likers: SocialReactionUserDTO[]): string {
  const names = likers.slice(0, 2).map((liker) => liker.name);
  if (names.length <= 1) return names[0] || "";
  return likers.length > 2 ? names.join(", ") : `${names[0]} and ${names[1]}`;
}

export default function CelebrationSocialHub({
  slugOrId,
  embedded = false,
  focusPostId,
  onPendingCountChange,
}: {
  slugOrId: string;
  embedded?: boolean;
  focusPostId?: string;
  onPendingCountChange?: (count: number) => void;
}) {
  const { user, openAuthModal } = useAuth();
  const [wedding, setWedding] = useState<WeddingDTO | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [posts, setPosts] = useState<SocialPostDTO[]>([]);
  const [pendingPosts, setPendingPosts] = useState<SocialPostDTO[]>([]);
  const [subEvents, setSubEvents] = useState<{ id: string; name: string }[]>([]);
  const [invitationGroups, setInvitationGroups] = useState<NonNullable<HubData["invitationGroups"]>>([]);
  const [needsInvitationGroup, setNeedsInvitationGroup] = useState(false);
  const [postGroupId, setPostGroupId] = useState("");
  const chooseAudience = canManage && invitationGroups.length > 0;
  const publishDialogRef = useRef<HTMLDialogElement>(null);
  const [publishError, setPublishError] = useState("");
  const [broadcast, setBroadcast] = useState<{
    templateConfigured: boolean;
    recipientCount: number;
    eligibleCount?: number;
    deliveryEnabled?: boolean;
    hostUpdateDeliveryEnabled?: boolean;
  } | null>(null);
  const scrolledFocusRef = useRef<string | null>(null);
  const loadedFocusRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [ceremonyFilter, setCeremonyFilter] = useState<CeremonyFilter>("all");
  const [feedGroupId, setFeedGroupId] = useState<string | null>(null);
  const requestedGroupRef = useRef<string | null>(null);
  const loadedGroupRef = useRef<string | null>(null);
  const [composerMode, setComposerMode] = useState<"post" | "announcement">("post");
  const [postContent, setPostContent] = useState("");
  const [attachment, setAttachment] = useState<{ id: string; mime: string } | null>(null);
  const postMediaId = attachment?.id;
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(true);
  const [eventInformationUpdate, setEventInformationUpdate] = useState(false);
  const draftKey = user?.id && wedding?.id ? `memorica:feed-draft:${user.id}:${wedding.id}` : null;
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null>(null);

  useEffect(() => {
    if (!draftKey) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) || "null");
      setPostContent(typeof draft?.text === "string" ? draft.text : "");
      setComposerMode(draft?.mode === "announcement" ? "announcement" : "post");
      setAttachment(typeof draft?.attachment?.id === "string" && typeof draft.attachment.mime === "string" ? draft.attachment : null);
      setNotifyWhatsApp(draft?.notifyWhatsApp !== false);
      setEventInformationUpdate(draft?.eventInformationUpdate === true);
    } catch { /* Browser storage may be unavailable. */ }
    setLoadedDraftKey(draftKey);
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || loadedDraftKey !== draftKey) return;
    try {
      if (!postContent && !attachment) sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey, JSON.stringify({
        text: postContent, mode: composerMode, attachment,
        notifyWhatsApp, eventInformationUpdate,
      }));
    } catch { /* The current draft stays available in the composer. */ }
  }, [draftKey, loadedDraftKey, postContent, composerMode, attachment, notifyWhatsApp, eventInformationUpdate]);

  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [confirmApprovalId, setConfirmApprovalId] = useState<string | null>(null);
  const [moderationError, setModerationError] = useState("");
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [likersDialog, setLikersDialog] = useState<{ postId: string; likers: SocialReactionUserDTO[] } | null>(null);
  const [notice, setNotice] = useState("");

  const applyHubData = useCallback((data: HubData) => {
    setWedding(data.wedding);
    setCanManage(Boolean(data.canManage));
    setPosts(data.posts || []);
    setPendingPosts(data.pendingPosts || []);
    setSubEvents(data.subEvents || []);
    setInvitationGroups(data.invitationGroups ?? []);
    setNeedsInvitationGroup(data.needsInvitationGroup === true);
    setBroadcast(data.broadcast || null);
  }, []);

  const load = useCallback(
    async (filter: CeremonyFilter = ceremonyFilter) => {
      const requestId = ++requestSeqRef.current;
      const activeFocus = focusPostId || null;
      const groupId = requestedGroupRef.current;
      setLoading(true);
      setErrorCode(null);
      setErrorMessage(null);
      try {
        const query = new URLSearchParams();
        if (filter !== "all") {
          query.set("subEventId", filter === "overall" ? "overall" : filter);
        }
        if (groupId) query.set("previewGroupId", groupId);
        if (activeFocus) query.set("postId", activeFocus);
        const queryString = query.toString();
        const res = await fetch(
          `/api/weddings/${slugOrId}/social${queryString ? `?${queryString}` : ""}`,
          {
          cache: "no-store",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
        });
        const data = await res.json();
        // Ignore stale responses when the event, filter or selected post changed.
        if (requestId !== requestSeqRef.current) return;
        if (!res.ok) {
          loadedFocusRef.current = null;
          setErrorCode(data.code || (res.status === 401 ? "AUTH_REQUIRED" : "ERROR"));
          setErrorMessage(data.error || "Unable to open celebration feed.");
          return;
        }
        if (groupId && !data.invitationGroups?.some((group: { id: string }) => group.id === groupId)) {
          requestedGroupRef.current = null;
          setFeedGroupId(null);
        }
        loadedGroupRef.current = requestedGroupRef.current;
        applyHubData(data);
        loadedFocusRef.current = activeFocus;
      } catch {
        if (requestId !== requestSeqRef.current) return;
        loadedFocusRef.current = null;
        setErrorCode("ERROR");
        setErrorMessage("Failed to load celebration feed.");
      } finally {
        if (requestId === requestSeqRef.current) setLoading(false);
      }
    },
    [slugOrId, user, applyHubData, ceremonyFilter, focusPostId]
  );

  useEffect(() => {
    scrolledFocusRef.current = null;
    requestedGroupRef.current = null;
    loadedGroupRef.current = null;
    setFeedGroupId(null);
    setCeremonyFilter("all");
    void load("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugOrId, user?.id, focusPostId]);

  useEffect(() => {
    if (!focusPostId || loading || loadedFocusRef.current !== focusPostId) return;
    if (scrolledFocusRef.current === focusPostId) return;
    if (!posts.some((post) => post.id === focusPostId)) return;
    const element = document.getElementById(`post-${focusPostId}`);
    if (!element) return;
    scrolledFocusRef.current = focusPostId;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }, [focusPostId, loading, posts]);

  useEffect(() => {
    onPendingCountChange?.(pendingPosts.length);
  }, [pendingPosts.length, onPendingCountChange]);

  useEffect(() => {
    if (!approvalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !moderatingId) {
        setConfirmApprovalId(null);
        setModerationError("");
        setApprovalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approvalOpen, moderatingId]);

  useEffect(() => {
    if (!likersDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLikersDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [likersDialog]);

  async function uploadMedia(file: File): Promise<{ id: string; mime: string }> {
    if (!wedding) throw new Error("Event not loaded.");
    if (isInvitationVideoFile(file)) {
      if (!/\.(mp4|webm)$/i.test(file.name) && !isInvitationVideoMime(file.type)) {
        throw new Error("Choose MP4 or WebM. Export MOV/iPhone videos as MP4 with H.264 video and AAC audio.");
      }
      if (file.size > MAX_UPLOADED_INVITATION_VIDEO_BYTES) {
        throw new Error("Feed videos must be 20 MB or smaller.");
      }
      if (file.size === 0) throw new Error("The selected video is empty. Please choose another file.");
      const mime = isInvitationVideoMime(file.type)
        ? file.type : /\.webm$/i.test(file.name) ? "video/webm" : "video/mp4";
      if (file.size > MAX_INVITATION_VIDEO_BYTES) {
        const endpoint = `/api/weddings/${wedding.id}/social-video`;
        const authorization = await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mime, size: file.size }),
        });
        const credentials = await authorization.json().catch(() => null) as {
          clientToken?: unknown;
          pathname?: unknown;
          id?: unknown;
          error?: unknown;
        } | null;
        if (!authorization.ok ||
            typeof credentials?.clientToken !== "string" ||
            typeof credentials.pathname !== "string" ||
            typeof credentials.id !== "string") {
          throw new Error(typeof credentials?.error === "string" ? credentials.error : "Could not start the video upload.");
        }
        const { put } = await import("@vercel/blob/client");
        await put(credentials.pathname, file, {
          access: "private",
          token: credentials.clientToken,
          contentType: mime,
          onUploadProgress: ({ percentage }) => setNotice(
            percentage < 100
              ? `Uploading video… ${Math.floor(percentage)}%`
              : "Verifying video…"
          ),
        });
        const response = await fetch(endpoint, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: credentials.id, mime, name: file.name.slice(0, 255) }),
        });
        const result = await response.json().catch(() => null) as {
          asset?: { id?: unknown; mime?: unknown };
          error?: unknown;
        } | null;
        if (!response.ok || typeof result?.asset?.id !== "string" || !isInvitationVideoMime(result.asset.mime)) {
          throw new Error(typeof result?.error === "string" ? result.error : "Could not add the uploaded video to the feed.");
        }
        return { id: result.asset.id, mime: result.asset.mime };
      }
    }
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/weddings/${wedding.id}/media?scope=social`, {
      method: "POST",
      credentials: "same-origin",
      headers: { ...encodeUserHintHeader(user) },
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as {
      asset?: { id: string; mime: string };
      error?: string;
    };
    if (!res.ok || !data.asset) {
      throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
    }
    return data.asset;
  }

  async function handlePostMediaSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingMedia(true);
    setNotice("");
    try {
      setAttachment(await uploadMedia(file));
      setNotice("");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not upload attachment.");
    } finally {
      setUploadingMedia(false);
    }
  }

  function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!wedding || submitting || needsInvitationGroup || (!postContent.trim() && !postMediaId)) return;
    if (canManage && notifyWhatsApp && (composerMode === "announcement" || eventInformationUpdate) && !postContent.trim()) {
      setNotice("Add the event details to send this update on WhatsApp.");
      return;
    }
    if (chooseAudience) {
      setPostGroupId("");
      setPublishError("");
      publishDialogRef.current?.showModal();
      return;
    }
    void publishPost(null);
  }

  async function publishPost(groupId: string | null) {
    if (!wedding || submitting) return;
    const isAnnouncement = canManage && composerMode === "announcement";
    setSubmitting(true);
    setNotice("");
    setPublishError("");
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
            invitationGroupId: canManage ? groupId : undefined,
            category: "announcement",
            mediaAssetId: postMediaId,
            notifyWhatsApp,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          update?: unknown;
          notification?: PostNotificationPreparation;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Could not publish announcement.");
        if (draftKey) { try { sessionStorage.removeItem(draftKey); } catch { /* Storage may be unavailable. */ } }
        setPostContent("");
        setAttachment(null);
        setNotifyWhatsApp(true);
        setEventInformationUpdate(false);
        setNotice(
          postNotificationNotice(
            "Announcement posted to the celebration feed.",
            data.notification
          )
        );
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
            kind: postMediaId ? "photo" : "moment",
            content: postContent,
            mediaAssetId: postMediaId,
            invitationGroupId: canManage ? groupId : undefined,
            notifyWhatsApp: canManage && notifyWhatsApp,
            eventInformationUpdate: canManage && eventInformationUpdate,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as HubData & { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not share moment.");
        refreshFeedAfterMutation(data);
        if (draftKey) { try { sessionStorage.removeItem(draftKey); } catch { /* Storage may be unavailable. */ } }
        setPostContent("");
        setAttachment(null);
        setNotifyWhatsApp(true);
        setEventInformationUpdate(false);
        if (data.pendingSubmission) {
          setNotice(
            "Thank you! Your post was sent to the host and will appear here once approved."
          );
        } else {
          setNotice(
            postNotificationNotice(
              "Post shared with the celebration.",
              data.notification
            )
          );
        }
      }
      publishDialogRef.current?.close();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to publish post.";
      if (publishDialogRef.current?.open) setPublishError(message);
      else setNotice(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLike(postId: string) {
    if (!wedding) return;
    const res = await fetch(`/api/weddings/${wedding.id}/social`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...encodeUserHintHeader(user),
      },
      body: JSON.stringify({ action: "react", postId, emoji: "like" }),
    });
    if (res.ok) {
      const data = await res.json();
      refreshFeedAfterMutation(data);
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
      refreshFeedAfterMutation(data);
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
      refreshFeedAfterMutation(data);
    }
  }

  async function handlePinPost(postId: string, pinned: boolean) {
    if (!wedding || pinningId) return;
    setPinningId(postId);
    setNotice("");
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/social`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({ action: pinned ? "pin" : "unpin", postId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not update pin.");
      refreshFeedAfterMutation(data);
      setNotice(
        pinned
          ? "Pinned to the top of the feed. Only one item stays pinned."
          : "Post unpinned."
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update pin.");
    } finally {
      setPinningId(null);
    }
  }

  function closeApproval() {
    if (moderatingId) return;
    setConfirmApprovalId(null);
    setModerationError("");
    setApprovalOpen(false);
  }

  async function handleModerate(postId: string, decision: "approve" | "reject", invitationGroupId?: string | null) {
    if (!wedding || moderatingId) return;
    setModeratingId(postId);
    setNotice("");
    setModerationError("");
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/social`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({ action: "moderate", postId, decision, invitationGroupId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not update this post.");
      refreshFeedAfterMutation(data);
      setConfirmApprovalId(null);
      setNotice(
        decision === "approve"
          ? "Post approved and now visible in the feed."
          : "Post rejected and hidden from the feed."
      );
    } catch (err) {
      setModerationError(err instanceof Error ? err.message : "Could not update this post.");
    } finally {
      setModeratingId(null);
    }
  }

  function refreshFeedAfterMutation(data: HubData) {
    if (requestedGroupRef.current) void load("all");
    else applyHubData(data);
  }

  function selectFeedGroup(groupId: string | null) {
    if (requestedGroupRef.current === groupId) return;
    requestedGroupRef.current = groupId;
    setFeedGroupId(groupId);
    setCeremonyFilter("all");
    void load("all");
  }

  function selectCeremonyFilter(next: CeremonyFilter) {
    setCeremonyFilter(next);
    void load(next);
  }

  if (loading && !wedding) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center space-y-3">
        <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-rose-200 border-t-rose-700" />
        <p className="text-sm text-stone-500">Opening Wedding Circle...</p>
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
              : "Wedding Circle access"}
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            {errorCode === "WHATSAPP_NUMBER_REQUIRED"
              ? "Add your WhatsApp number so we can send RSVP confirmations and celebration updates. Use the prompt shown on your screen, then come back to the feed."
              : errorCode === "FORBIDDEN_NOT_INVITED"
              ? "Wedding Circle is currently unavailable for this invitation. You can still open your invitation and view your RSVP."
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
              Open invitation
            </Link>
            <Link
              href={`/invite/${slugOrId}#rsvp`}
              className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Update RSVP
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isAnnouncementComposer = canManage && composerMode === "announcement";
  const usesEventInfoTemplate = isAnnouncementComposer || eventInformationUpdate;
  const selectedDeliveryEnabled = usesEventInfoTemplate
    ? broadcast?.hostUpdateDeliveryEnabled : broadcast?.deliveryEnabled;
  const allEligibleCount = broadcast?.eligibleCount ?? broadcast?.recipientCount ?? 0;
  const audienceOptions = [
    { id: ALL_INVITATION_GROUPS, name: "All groups", eligibleCount: allEligibleCount },
    ...invitationGroups,
  ];
  const selectedAudience = audienceOptions.find(option => option.id === postGroupId);
  const eligibleNotificationCount = chooseAudience ? selectedAudience?.eligibleCount ?? 0 : allEligibleCount;

  return (
    <div className={`mood-${wedding.moodTheme} ${embedded ? "space-y-5" : "mx-auto max-w-4xl px-4 py-6 sm:py-8 space-y-6"}`}>
      {!embedded && (
        <section className="mood-hero relative overflow-hidden rounded-3xl p-6 sm:p-8 shadow-lg space-y-4">
          <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
          <span aria-hidden="true" className="pointer-events-none absolute -left-8 bottom-0 h-28 w-28 rounded-full bg-amber-300/20 blur-2xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-amber-200">
              <Sparkles className="h-3.5 w-3.5" />
              Wedding Circle
            </span>
            <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-semibold text-white">
              {formatCountdownLabel(wedding.date, wedding.endDate)}
            </span>
          </div>

          <div className="relative space-y-1">
            <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight">
              {wedding.coupleNames || wedding.eventTitle}
            </h1>
            {wedding.coupleNames && (
              <p className="text-sm sm:text-base text-white/85">{wedding.eventTitle}</p>
            )}
          </div>

          <div className="relative flex flex-wrap items-center gap-4 text-xs text-white/90">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-amber-300" />
              {formatWeddingDateRange(wedding.date, wedding.endDate)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-amber-300" />
              {wedding.venue}
            </span>
          </div>

          <div className="relative flex flex-wrap gap-2 pt-2">
            <Link
              href={`/invite/${wedding.slug}`}
              className="rounded-xl bg-white/15 border border-white/25 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              View invitation
            </Link>
            <Link
              href={`/invite/${wedding.slug}#rsvp`}
              className="rounded-xl bg-white/15 border border-white/25 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              Update RSVP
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
        <button
          type="button"
          onClick={() => setApprovalOpen(true)}
          className="flex w-full items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-left shadow-sm transition hover:bg-amber-100/70 active:scale-[0.99]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Clock3 className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-stone-900">
              {pendingPosts.length} post{pendingPosts.length === 1 ? "" : "s"} awaiting approval
            </span>
            <span className="block text-xs text-stone-600">
              Guest posts stay hidden until you approve them.
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-amber-600 px-3.5 py-2 text-xs font-bold text-white">
            Review
          </span>
        </button>
      )}

      {approvalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Posts awaiting approval"
          className="sheet-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/40 sm:p-4 backdrop-blur-sm"
          onClick={closeApproval}
        >
          <div
            className="sheet-panel relative w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-amber-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 pr-2">
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-stone-900">
                  <Clock3 className="h-5 w-5 text-amber-700" />
                  Posts awaiting approval
                  {pendingPosts.length > 0 && (
                    <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      {pendingPosts.length}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-stone-500 leading-relaxed">
                  Guest posts appear in the feed only after you approve them. Rejected posts stay hidden.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={closeApproval}
                className="shrink-0 rounded-full bg-stone-100 p-2 text-stone-500 transition hover:bg-stone-200 hover:text-stone-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {moderationError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{moderationError}</p>}
            {pendingPosts.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                  <Sparkles className="h-6 w-6" />
                </span>
                <p className="font-serif text-lg font-bold text-stone-900">All caught up!</p>
                <p className="text-sm text-stone-500">No posts are waiting for your approval.</p>
                <button
                  type="button"
                  onClick={closeApproval}
                  className="mood-button inline-flex min-h-11 items-center rounded-xl px-5 py-2.5 text-xs font-semibold shadow-sm"
                >
                  Done
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingPosts.map((post) => (
                  <article key={post.id} className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2.5 shadow-sm">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 font-serif text-xs font-bold text-rose-800 overflow-hidden">
                        {post.authorAvatarUrl ? (
                          <img src={post.authorAvatarUrl} alt={post.authorName} className="h-full w-full object-cover" />
                        ) : (
                          post.authorName.charAt(0).toUpperCase()
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-stone-900">{post.authorName}</span>
                          {canManage && post.invitationGroupName && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">{post.invitationGroupName}</span>}
                          {canManage && post.subEventName && (
                            <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-800">
                              {post.subEventName}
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
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                        <Clock3 className="h-3 w-3" /> Pending
                      </span>
                    </div>
                    <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">{post.content}</p>
                    {post.mediaAssetId && (
                      <FeedAttachment
                        id={post.mediaAssetId}
                        mime={post.mediaMime}
                        alt="Guest photo awaiting approval"
                        className="max-h-64 w-full rounded-xl object-contain bg-stone-50 border border-stone-100"
                      />
                    )}
                    {confirmApprovalId === post.id ? (
                      <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                        <p className="text-sm font-semibold text-stone-900">Approve for {post.invitationGroupName}?</p>
                        <p className="text-xs text-stone-600">This is {post.authorName}’s invitation group.</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={Boolean(moderatingId)} onClick={() => setConfirmApprovalId(null)}
                            className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold">Cancel</button>
                          <button type="button" disabled={Boolean(moderatingId)}
                            onClick={() => void handleModerate(post.id, "approve", post.invitationGroupId)}
                            className="min-h-11 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-40">
                            {moderatingId === post.id ? "Approving…" : `Approve for ${post.invitationGroupName}`}
                          </button>
                        </div>
                      </div>
                    ) : <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(moderatingId)}
                        onClick={() => {
                          setModerationError("");
                          if (post.invitationGroupId) setConfirmApprovalId(post.id);
                          else void handleModerate(post.id, "approve");
                        }}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 active:scale-95 disabled:opacity-40"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(moderatingId)}
                        onClick={() => void handleModerate(post.id, "reject")}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 active:scale-95 disabled:opacity-40"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {likersDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`People who liked this post (${likersDialog.likers.length})`}
          className="sheet-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/40 sm:p-4 backdrop-blur-sm"
          onClick={() => setLikersDialog(null)}
        >
          <div
            className="sheet-panel relative w-full max-w-sm max-h-[82dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-stone-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 pr-2">
                <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-stone-900">
                  <span aria-hidden="true" className="text-lg leading-none">{SOCIAL_REACTIONS[0].symbol}</span>
                  Liked by
                  <span className="rounded-full bg-rose-700 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                    {likersDialog.likers.length}
                  </span>
                </h2>
                <p className="text-xs text-stone-500">Everyone who liked this post.</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setLikersDialog(null)}
                className="shrink-0 rounded-full bg-stone-100 p-2 text-stone-500 transition hover:bg-stone-200 hover:text-stone-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="space-y-1">
              {likersDialog.likers.map((liker) => (
                <li key={liker.userId} className="flex items-center gap-3 rounded-2xl px-2 py-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-rose-100 font-serif text-xs font-bold text-rose-800">
                    {liker.avatarUrl ? (
                      <img src={liker.avatarUrl} alt={liker.name} className="h-full w-full object-cover" />
                    ) : (
                      liker.name.charAt(0).toUpperCase()
                    )}
                  </span>
                  <span className="min-w-0 truncate text-sm font-semibold text-stone-800">{liker.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreatePost}
        className="rounded-3xl border border-stone-200/80 bg-white p-4 sm:p-5 shadow-[0_2px_16px_rgba(28,25,23,0.05)] space-y-3"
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
              <Send className="h-3.5 w-3.5" /> Share post
            </button>
            <button
              type="button"
              onClick={() => setComposerMode("announcement")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                composerMode === "announcement" ? "mood-button" : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" /> Post an announcement
            </button>
          </div>
        )}

        <div className="flex gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 font-serif text-sm font-bold text-rose-800 overflow-hidden">
            {user?.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
            ) : (
              (user?.name || "?").charAt(0).toUpperCase()
            )}
          </div>
          <textarea
            rows={3}
            value={postContent}
            onChange={(e) => setPostContent(e.target.value)}
            placeholder={
              isAnnouncementComposer
                ? "Share important event details, such as a new time, venue, or meetup point..."
                : "Share a post with everyone here — news, photos, plans..."
            }
            aria-label={isAnnouncementComposer ? "Announcement text" : "Post text"}
            className="w-full flex-1 rounded-2xl border border-stone-200 bg-stone-50 p-3 text-sm transition focus:border-rose-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-100"
          />
        </div>


        {attachment && (
          <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-stone-50">
            <FeedAttachment
              id={attachment.id}
              mime={attachment.mime}
              alt="Attached photo or video"
              className="max-h-64 w-full object-contain"
            />
            <button
              type="button"
              onClick={() => setAttachment(null)}
              className="absolute top-2 right-2 rounded-full bg-stone-900/75 px-3 py-1 text-xs font-semibold text-white"
            >
              Remove attachment
            </button>
          </div>
        )}

        {!canManage && needsInvitationGroup && (
          <p className="text-sm text-stone-600">Posting isn’t available right now. Contact your host for help.</p>
        )}

        {canManage && (
          <div className="space-y-2 rounded-xl bg-stone-50 border border-stone-200 p-3">
            <div className="relative flex items-center gap-1">
              <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-stone-800">
                <input type="checkbox" checked={notifyWhatsApp} onChange={event => setNotifyWhatsApp(event.target.checked)} className="h-4 w-4 accent-emerald-700" />
                Notify guests on WhatsApp
              </label>
              <ComposerHelp label="WhatsApp notification details">
                {chooseAudience ? "The number of eligible WhatsApp recipients appears when you choose an audience." : eligibleNotificationCount > 0
                  ? `${eligibleNotificationCount} approved guest${eligibleNotificationCount === 1 ? "" : "s"} with RSVP Yes, a valid WhatsApp number and update opt-in. ${selectedDeliveryEnabled ? "Notifications are queued after publishing." : "WhatsApp delivery is waiting for setup."}`
                  : "No guests currently meet the WhatsApp rules. They need RSVP Yes, approved access, a valid WhatsApp number and update opt-in."}
              </ComposerHelp>
            </div>
            {notifyWhatsApp && !isAnnouncementComposer && (
              <div className="relative flex items-center gap-1">
                <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-stone-800">
                  <input type="checkbox" checked={eventInformationUpdate} onChange={event => setEventInformationUpdate(event.target.checked)} className="h-4 w-4 accent-emerald-700" />
                  This updates wedding information for confirmed guests
                </label>
                <ComposerHelp label="Wedding information details">Use for changes to event details, such as timing, venue, dress code, or travel.</ComposerHelp>
              </div>
            )}
            {notifyWhatsApp && usesEventInfoTemplate && !postContent.trim() && postMediaId && (
              <p className="text-xs text-stone-600">Add the event details to send this update on WhatsApp.</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 active:scale-95">
              <Camera className="h-4 w-4 text-rose-700" />
              {uploadingMedia ? "Uploading..." : "Take photo"}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={uploadingMedia || submitting}
                onChange={handlePostMediaSelect}
                className="sr-only"
              />
            </label>
            <label className="inline-flex min-h-11 cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-100">
              <Video className="h-4 w-4 text-rose-700" />
              Record video
              <input
                type="file"
                accept="video/*"
                capture="environment"
                disabled={uploadingMedia || submitting}
                onChange={handlePostMediaSelect}
                className="sr-only"
              />
            </label>
            <label className="inline-flex min-h-11 cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 active:scale-95">
              <ImagePlus className="h-4 w-4 text-rose-700" />
              {uploadingMedia ? "Uploading..." : "Upload photo or video"}
              <input
                type="file"
                accept="image/*,video/mp4,video/webm"
                disabled={uploadingMedia || submitting}
                onChange={handlePostMediaSelect}
                className="sr-only"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              uploadingMedia ||
              needsInvitationGroup ||
              (!postContent.trim() && !postMediaId)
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
              ? "Publish announcement"
              : "Share post"}
          </button>
        </div>
        {!canManage && (
          <p className="text-[11px] text-stone-400">
            Your post will appear in the feed once the host approves it.
          </p>
        )}
      </form>

      {chooseAudience && (
        <dialog ref={publishDialogRef} aria-labelledby="publish-audience-heading"
          onCancel={event => { if (submitting) event.preventDefault(); }}
          className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-emerald-100 bg-white p-5 shadow-xl backdrop:bg-stone-950/45 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-3xl sm:p-6">
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (selectedAudience) void publishPost(selectedAudience.id);
          }}>
            <h2 id="publish-audience-heading" className="font-serif text-xl font-bold text-stone-900">
              Who should see this {isAnnouncementComposer ? "announcement" : "post"}?
            </h2>
            <fieldset disabled={submitting} className="space-y-2">
              <legend className="sr-only">Audience</legend>
              {audienceOptions.map(group => (
                <label key={group.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-semibold ${postGroupId === group.id ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-stone-200 text-stone-800"}`}>
                  <input type="radio" name="invitation-group" value={group.id} checked={postGroupId === group.id}
                    onChange={() => setPostGroupId(group.id)} className="h-4 w-4 accent-emerald-700" />
                  {group.name}
                </label>
              ))}
            </fieldset>
            {notifyWhatsApp && selectedAudience && (
              <p className="text-sm text-stone-600">{eligibleNotificationCount} {eligibleNotificationCount === 1 ? "guest is" : "guests are"} eligible for WhatsApp updates.
                {eligibleNotificationCount > 0 && !selectedDeliveryEnabled && " WhatsApp delivery is waiting for setup."}</p>
            )}
            {publishError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{publishError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={submitting} onClick={() => publishDialogRef.current?.close()}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Cancel</button>
              <button type="submit" disabled={!selectedAudience || submitting}
                className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40">
                {submitting ? "Publishing…" : selectedAudience ? `Publish to ${selectedAudience.id === ALL_INVITATION_GROUPS ? "all groups" : selectedAudience.name}` : "Publish"}
              </button>
            </div>
          </form>
        </dialog>
      )}

      {chooseAudience && (
        <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar" role="group" aria-label="Filter feed by invitation group">
          {[{ id: null, name: "Overall" }, ...invitationGroups].map(group => (
            <button
              key={group.id ?? "overall"}
              type="button"
              aria-pressed={feedGroupId === group.id}
              onClick={() => selectFeedGroup(group.id)}
              className={`min-h-11 shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${
                feedGroupId === group.id
                  ? "bg-emerald-800 text-white"
                  : "border border-stone-200 bg-white text-stone-700 hover:bg-emerald-50"
              }`}
            >
              {group.name}
            </button>
          ))}
        </div>
      )}

      {canManage && !chooseAudience && subEvents.length > 0 && (
        <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar" role="group" aria-label="Filter feed by celebration">
          {[
            { id: "all" as CeremonyFilter, label: "All posts" },
            { id: "overall" as CeremonyFilter, label: "General" },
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

      {loading && feedGroupId !== loadedGroupRef.current ? (
        <p role="status" className="py-8 text-center text-sm text-stone-500">Loading feed…</p>
      ) : posts.length === 0 ? (
        <div className="celebration-empty">
          <img
            src="/illustrations/social-memories.jpg"
            alt="Joyful friends and family celebration photo frames with sparklers and fairy lights"
            className="mx-auto mb-3 h-40 w-auto object-contain mix-blend-multiply"
          />
          <h3>Nothing here yet</h3>
          <p>
            {feedGroupId
              ? "Posts shared with this group or all groups will appear here."
              : ceremonyFilter === "all"
                ? "Be the first to share a post with everyone here."
                : "Posts tagged here will appear in this view."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => {
            const likers = post.likedBy ?? [];
            const likeCount = post.likedBy ? likers.length : post.reactions?.like ?? 0;
            const liked = post.myReactions?.includes("like") ?? false;
            const commentsOpen = Boolean(expandedComments[post.id]);
            return (
            <article
              key={post.id}
              id={`post-${post.id}`}
              className={`scroll-mt-24 rounded-3xl border bg-white p-4 sm:p-5 space-y-3 shadow-[0_2px_16px_rgba(28,25,23,0.05)] transition-shadow duration-200 hover:shadow-[0_8px_28px_rgba(28,25,23,0.09)] ${
                post.kind === "announcement"
                  ? "border-rose-200 border-l-4 border-l-rose-600 bg-gradient-to-b from-rose-50/50 to-white"
                  : "border-stone-200/80"
              } ${focusPostId === post.id ? "ring-2 ring-emerald-500 ring-offset-2" : ""}`}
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
                      {post.kind === "announcement" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                          <Megaphone className="h-3 w-3" /> Announcement
                        </span>
                      )}
                      {canManage && post.invitationGroupName && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">{post.invitationGroupName}</span>}
                      {canManage && post.subEventName && (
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

                {(canManage || post.authorUserId === user?.id) && (
                  <details className="post-menu relative shrink-0">
                    <summary
                      aria-label={`More actions for ${post.authorName}'s post`}
                      className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-xl text-stone-500 transition hover:bg-stone-100 hover:text-stone-800 [&::-webkit-details-marker]:hidden"
                    >
                      <Ellipsis className="h-5 w-5" />
                    </summary>
                    <div className="absolute right-0 z-20 mt-1 w-48 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-xl">
                      {canManage && post.status === "approved" && (
                        <button
                          type="button"
                          disabled={pinningId === post.id}
                          onClick={(e) => {
                            e.currentTarget.closest("details")?.removeAttribute("open");
                            void handlePinPost(post.id, !post.isPinned);
                          }}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-stone-800 hover:bg-emerald-50 hover:text-emerald-900 disabled:opacity-50"
                        >
                          {post.isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                          {post.isPinned ? "Unpin" : "Pin to top"}
                        </button>
                      )}
                      {(post.authorUserId === user?.id || canManage) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.currentTarget.closest("details")?.removeAttribute("open");
                            void handleDeletePost(post.id);
                          }}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                          Delete post
                        </button>
                      )}
                    </div>
                  </details>
                )}
              </div>

              <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">
                {post.content}
              </p>

              {post.mediaAssetId && (
                <FeedAttachment
                        id={post.mediaAssetId}
                        mime={post.mediaMime}
                  alt="Celebration moment"
                  className="max-h-96 w-full rounded-2xl object-contain bg-stone-50 border border-stone-100"
                />
              )}

              {canManage && (post.kind === "announcement" || post.notificationDelivery) && <PostDeliveryStatus eventId={wedding.id} postId={post.id} initial={post.notificationDelivery} />}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  aria-pressed={liked}
                  aria-label={liked ? "Unlike this post" : "Like this post"}
                  onClick={() => void handleLike(post.id)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                    liked
                      ? "border-rose-400 bg-rose-50 text-rose-900"
                      : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  <span aria-hidden="true" className="text-sm leading-none">{SOCIAL_REACTIONS[0].symbol}</span>
                  <span>Like</span>
                  <span className="tabular-nums">{likeCount}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={commentsOpen}
                  aria-label={`${post.comments.length} comment${post.comments.length === 1 ? "" : "s"} — ${commentsOpen ? "hide" : "show"} comments`}
                  onClick={() =>
                    setExpandedComments((prev) => ({
                      ...prev,
                      [post.id]: !prev[post.id],
                    }))
                  }
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                    commentsOpen
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="tabular-nums">{post.comments.length}</span>
                </button>
              </div>

              {likers.length > 0 && (
                <div className="flex items-center gap-1.5 text-xs text-stone-600">
                  <span className="shrink-0 font-semibold text-stone-700">Liked by</span>
                  {likers.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => setLikersDialog({ postId: post.id, likers })}
                      aria-label={`Liked by ${likers.length} people — view everyone who liked this post`}
                      className="inline-flex min-h-11 min-w-0 items-center gap-1 rounded-lg px-0.5 text-left text-xs font-medium text-stone-600 transition hover:text-stone-900"
                    >
                      <span className="truncate">{likerSummary(likers)}</span>
                      <span aria-hidden="true" className="shrink-0 text-sm font-bold leading-none text-stone-500">…</span>
                    </button>
                  ) : (
                    <span className="min-w-0 truncate">{likerSummary(likers)}</span>
                  )}
                </div>
              )}

              {commentsOpen && (
                <div className="space-y-3 border-t border-dashed border-stone-200 pt-3">
                  {post.comments.length === 0 ? (
                    <p className="text-xs text-stone-400">
                      No comments yet — be the first to say something.
                    </p>
                  ) : (
                    <div className="space-y-2.5 relative">
                      <span
                        aria-hidden="true"
                        className="absolute left-[15px] top-2 bottom-2 w-px bg-stone-200"
                      />
                      {post.comments.map((c) => (
                        <div key={c.id} className="relative flex gap-2.5">
                          <span className="z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 font-serif text-[11px] font-bold text-rose-800 overflow-hidden ring-2 ring-white">
                            {c.authorAvatarUrl ? (
                              <img
                                src={c.authorAvatarUrl}
                                alt={c.authorName}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              c.authorName.charAt(0).toUpperCase()
                            )}
                          </span>
                          <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-stone-50 border border-stone-100 px-3 py-2">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-xs font-bold text-stone-900">
                                {c.authorName}
                              </span>
                              <span className="text-[10px] text-stone-400">
                                {new Date(c.createdAt).toLocaleString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            <p className="text-xs text-stone-700 leading-relaxed whitespace-pre-line">
                              {c.content}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex w-full min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 font-serif text-[11px] font-bold text-rose-800 overflow-hidden">
                      {user?.avatarUrl ? (
                        <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
                      ) : (
                        (user?.name || "?").charAt(0).toUpperCase()
                      )}
                    </span>
                    <input
                      type="text"
                      placeholder="Write a comment..."
                      aria-label="Write a comment"
                      maxLength={1000}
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
                      className="min-w-0 flex-1 min-h-11 rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-sm transition focus:border-rose-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-100"
                    />
                    <button
                      type="button"
                      onClick={() => handleComment(post.id)}
                      className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 active:scale-95"
                    >
                      Comment
                    </button>
                  </div>
                </div>
              )}
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FeedAttachment({ id, mime, alt, className }: {
  id: string;
  mime?: string | null;
  alt: string;
  className: string;
}) {
  const src = `/api/media/${id}`;
  return mime?.startsWith("video/")
    ? <video src={src} aria-label={alt} className={className} playsInline controls preload="metadata" />
    : <img src={src} alt={alt} className={className} />;
}

function ComposerHelp({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="composer-help group shrink-0">
      <summary aria-label={label} className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-full text-emerald-800">
        <Info size={17} aria-hidden="true" />
      </summary>
      <div className="composer-help-panel rounded-xl border border-stone-200 bg-white p-3 text-xs leading-relaxed text-stone-700 shadow-lg">
        {children}
      </div>
    </details>
  );
}
