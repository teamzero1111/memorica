"use client";

import React, { useId, useState } from "react";
import dynamic from "next/dynamic";
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  Ellipsis,
  Pencil,
  Loader2,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { invitationShareUrl, invitationWhatsAppUrl } from "@/lib/invitation-sharing";
import { useAuth } from "@/components/AuthProvider";
import { INVITATION_FILE_ACCEPT, isInvitationVideoFile, isInvitationVideoMime, MAX_INVITATION_VIDEO_BYTES, MAX_UPLOADED_INVITATION_VIDEO_BYTES } from "@/lib/invitation-video";
import type { EventMedia, EventSetup } from "@/lib/event-setup";
import type { InvitationMusic } from "@/lib/invitation-music";
import type { InvitationLibraryItemDTO, WeddingDTO } from "@/lib/types";
import { encodeUserHintHeader } from "@/lib/types";
import InvitationMusicEditor from "./InvitationMusicEditor";

const InvitationTemplateComposer = dynamic(() => import("./InvitationTemplateComposer"), {
  loading: () => <p role="status" className="py-3 text-sm text-stone-600">Loading invitation template…</p>,
});

function HelpTip({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <details className="group inline-block align-middle">
      <summary
        aria-label={`Help: ${label}`}
        aria-describedby={id}
        className="ml-1 inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-800 [&::-webkit-details-marker]:hidden"
      >
        ⓘ
      </summary>
      <p id={id} className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs font-normal leading-relaxed text-emerald-950">
        {children}
      </p>
    </details>
  );
}

function fileKind(mime: string): string {
  if (mime.startsWith("image/")) return "Image";
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("video/")) return "Video";
  return "File";
}

function Thumb({ asset }: { asset: EventMedia }) {
  if (asset.mime.startsWith("image/")) {
    return <img src={`/api/media/${asset.id}`} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 bg-stone-50 object-cover" />;
  }
  const Icon = asset.mime.startsWith("video/") ? Film : FileText;
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-600">
      <Icon className="h-5 w-5" />
    </span>
  );
}

export default function InvitationLibraryEditor({
  wedding,
  setup,
  items,
  clearedTargets,
  onChange,
  busy,
  onNotice,
  onPreview,
  onUploadingChange,
  onMusicChange,
  onMusicUploadingChange,
  draftDirty = false,
}: {
  wedding: WeddingDTO;
  setup: EventSetup;
  items: InvitationLibraryItemDTO[];
  clearedTargets: string[];
  onChange: (items: InvitationLibraryItemDTO[], clearedTargets?: string[], useUploadedDesign?: boolean) => void;
  busy: boolean;
  onNotice: (text: string, error?: boolean) => void;
  onPreview: (key: string) => void;
  onUploadingChange: (uploading: boolean) => void;
  onMusicChange: (music: InvitationMusic | null) => void;
  onMusicUploadingChange: (uploading: boolean) => void;
  draftDirty?: boolean;
}) {
  const { user } = useAuth();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [creatingFromTemplate, setCreatingFromTemplate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newTarget, setNewTarget] = useState<string>("overall");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [removal, setRemoval] = useState<{ id: string; replacementId: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const isWedding = wedding.eventType === "Wedding";
  const photoMode = setup.invitationDesign === "photo-envelope";
  const disabled = busy || Boolean(uploadingId);

  function targetLabel(target: string): string {
    if (target === "overall") return "Overall event";
    const sub = setup.subEvents.find((item) => item.id === target);
    return sub?.name?.trim() || "Ceremony";
  }

  async function uploadFile(file: File, signal?: AbortSignal): Promise<EventMedia> {
    if (isInvitationVideoFile(file)) {
      if (!/\.(mp4|webm)$/i.test(file.name) && !["video/mp4", "video/webm"].includes(file.type)) {
        throw new Error("Choose MP4 or WebM. Export MOV/iPhone videos as MP4 with H.264 video and AAC audio.");
      }
      if (file.size > MAX_UPLOADED_INVITATION_VIDEO_BYTES) {
        throw new Error("Invitation videos must be 20 MB or smaller.");
      }
      if (file.size > MAX_INVITATION_VIDEO_BYTES) {
        const mime = isInvitationVideoMime(file.type)
          ? file.type : /\.webm$/i.test(file.name) ? "video/webm" : "video/mp4";
        const endpoint = `/api/weddings/${wedding.id}/invitation-video`;
        const headers = { "Content-Type": "application/json" };
        const authorization = await fetch(endpoint, {
          method: "POST", headers, body: JSON.stringify({ mime, size: file.size }), signal,
        });
        const credentials = await authorization.json().catch(() => null);
        if (!authorization.ok || !credentials?.clientToken) {
          throw new Error(credentials?.error || "Could not start the video upload.");
        }
        const { put } = await import("@vercel/blob/client");
        await put(credentials.pathname, file, {
          access: "private", token: credentials.clientToken, contentType: mime, abortSignal: signal,
          onUploadProgress: ({ percentage }) => onNotice(
            percentage < 100 ? `Uploading invitation video… ${Math.floor(percentage)}%` : "Verifying invitation video…"
          ),
        });
        const response = await fetch(endpoint, {
          method: "PUT", headers, signal,
          body: JSON.stringify({ id: credentials.id, mime, name: file.name.slice(0, 255) }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.asset) {
          throw new Error(result?.error || "Could not add the uploaded video to the invitation.");
        }
        return result.asset as EventMedia;
      }
    }
    if (file.size === 0) throw new Error("The selected file is empty. Please choose another file.");
    if (file.size > 20 * 1024 * 1024) throw new Error("Each file must be under 20 MB.");
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`/api/weddings/${wedding.id}/media`, {
      method: "POST",
      credentials: "same-origin",
      headers: { ...encodeUserHintHeader(user) },
      body: form,
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as { asset?: EventMedia; error?: string };
    if (!response.ok || !data.asset) {
      if (response.status === 413) throw new Error("This file is too large to upload. Try a smaller file.");
      throw new Error(data.error || `Upload failed (HTTP ${response.status}). Please try again.`);
    }
    return data.asset;
  }

  function labelForNew(name: string, target: string): string {
    const clean = name.trim();
    if (clean) return clean.slice(0, 80);
    const prefix = target === "overall" ? "Overall invitation" : `${targetLabel(target)} invitation`;
    let count = 1;
    while (items.some(item => item.name.trim().toLowerCase() === `${prefix} ${count}`.toLowerCase())) count++;
    return `${prefix} ${count}`;
  }

  function newLinkKey(target: string): string {
    const existingTargetItems = items.filter((item) => item.target === target);
    if (target === "overall" && existingTargetItems.length === 0 && !items.some((item) => item.linkKey === "overall")) {
      return "overall";
    }
    return crypto.randomUUID();
  }

  function addDraftEntry(asset: EventMedia, target: string, name: string, id: string, generated = false) {
    const defaultExists = items.some((item) => item.target === target && item.isDefault);
    const sub = setup.subEvents.find((item) => item.id === target);
    const shouldDefault = !defaultExists && (
      target === "overall" || !sub || !sub.useOverallInvitation
    );
    const linkKey = !generated && shouldDefault && target === "overall" ? newLinkKey(target) : id;
    const item: InvitationLibraryItemDTO = {
      id,
      linkKey,
      name: labelForNew(name, target),
      asset,
      target,
      isDefault: shouldDefault,
      publicTitle: target === "overall" ? wedding.eventTitle : targetLabel(target),
    };
    const nextCleared = clearedTargets.filter((entry) => target !== entry || shouldDefault);
    const useUploadedDesign = generated && target === "overall" && photoMode && setup.photos.length === 0;
    onChange([...items, item], nextCleared, useUploadedDesign);
  }

  async function addGeneratedInvitation(file: File, id: string, target: string, signal: AbortSignal) {
    setUploadingId(id);
    onUploadingChange(true);
    try {
      const asset = await uploadFile(file, signal);
      signal.throwIfAborted();
      addDraftEntry(asset, target, "", id, true);
      setCreatingFromTemplate(false);
      onNotice("Invitation added to this draft. Save invitation changes to activate its RSVP link.");
    } finally {
      setUploadingId(null);
      onUploadingChange(false);
    }
  }

  async function addInvitation() {
    if (disabled) return;
    setError("");
    if (!newFile) {
      setError("Choose an invitation image, PDF or video first.");
      return;
    }
    if (newName.trim().length > 80) {
      setError("Use a shorter internal name (80 characters or fewer).");
      return;
    }
    if (newName.trim() && items.some((item) => item.name.trim().toLowerCase() === newName.trim().toLowerCase())) {
      setError("Use a different internal name for each invitation.");
      return;
    }
    setUploadingId("new");
    onUploadingChange(true);
    onNotice("Uploading invitation…");
    try {
      const asset = await uploadFile(newFile);
      addDraftEntry(asset, newTarget, newName, crypto.randomUUID());
      setNewName("");
      setNewFile(null);
      setNewTarget("overall");
      setAdding(false);
      onNotice("Invitation added to this draft. Save invitation changes to apply it.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setError(message);
      onNotice(message, true);
    } finally {
      setUploadingId(null);
      onUploadingChange(false);
    }
  }

  async function replaceInvitation(entry: InvitationLibraryItemDTO, file: File) {
    if (disabled || entry.locked) return;
    setError("");
    setUploadingId(entry.id);
    onUploadingChange(true);
    onNotice("Replacing invitation file…");
    try {
      const asset = await uploadFile(file);
      const next = items.map((item) =>
        item.id === entry.id ? { ...item, asset } : item
      );
      onChange(next);
      onNotice(`Replaced the file for “${entry.name}”. Its link stays the same.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setError(message);
      onNotice(message, true);
    } finally {
      setUploadingId(null);
      onUploadingChange(false);
    }
  }

  function renameInvitation(id: string, name: string) {
    const next = items.map((item) => (item.id === id ? { ...item, name } : item));
    onChange(next);
  }

  function changeTarget(entry: InvitationLibraryItemDTO, target: string) {
    if (entry.locked) return;
    const nextCleared = new Set(clearedTargets);
    if (entry.isDefault && entry.target !== target) nextCleared.add(entry.target);
    const next = items.map((item) =>
      item.id === entry.id ? { ...item, target, isDefault: false } : item
    );
    onChange(next, Array.from(nextCleared));
    onNotice(`Moved “${entry.name}” to ${targetLabel(target)}.`);
  }

  function makeDefault(entry: InvitationLibraryItemDTO) {
    if (entry.locked) return;
    const next = items.map((item) => {
      if (item.target !== entry.target) return item;
      return item.id === entry.id ? { ...item, isDefault: true } : { ...item, isDefault: false };
    });
    onChange(next, clearedTargets.filter((target) => target !== entry.target));
    onNotice(`“${entry.name}” is now the default for ${targetLabel(entry.target)}. Save changes to apply it.`);
  }

  function candidatesFor(entry: InvitationLibraryItemDTO) {
    return items.filter((item) => item.id !== entry.id && item.target === entry.target && !item.locked);
  }

  function requestRemove(entry: InvitationLibraryItemDTO) {
    if (entry.locked) return;
    if (!entry.isDefault) {
      onChange(items.filter((item) => item.id !== entry.id));
      onNotice(`Removed “${entry.name}” from this draft. Save invitation changes to apply it.`);
      return;
    }
    const candidates = candidatesFor(entry);
    setRemoval({ id: entry.id, replacementId: candidates[0]?.id || "" });
  }

  function confirmRemove(useReplacement: boolean) {
    if (!removal) return;
    const entry = items.find((item) => item.id === removal.id);
    if (!entry) { setRemoval(null); return; }
    if (useReplacement) {
      if (!removal.replacementId) {
        setError("Choose the replacement invitation first.");
        return;
      }
      const next = items
        .filter((item) => item.id !== entry.id)
        .map((item) => item.id === removal.replacementId ? { ...item, isDefault: true } : item);
      const nextCleared = clearedTargets.filter((target) => target !== entry.target);
      onChange(next, nextCleared);
      onNotice(`Removed “${entry.name}”. “${next.find((item) => item.id === removal.replacementId)?.name}” is now the default.`);
    } else {
      if (entry.target === "overall" && candidatesFor(entry).length > 0) {
        setError("Choose a replacement overall invitation before removing the default.");
        return;
      }
      const next = items.filter((item) => item.id !== entry.id);
      const nextCleared = Array.from(new Set([...clearedTargets, entry.target]));
      onChange(next, nextCleared);
      onNotice(
        entry.target === "overall"
          ? "Overall default cleared in this draft. Save changes to apply it."
          : `“${entry.name}” removed. ${targetLabel(entry.target)} will use the overall invitation. Save changes to apply it.`
      );
    }
    setError("");
    setRemoval(null);
  }

  function guestLink(entry: InvitationLibraryItemDTO) {
    return invitationShareUrl(window.location.origin, wedding.slug, entry.linkKey);
  }

  function shareOnWhatsApp(entry: InvitationLibraryItemDTO) {
    window.open(invitationWhatsAppUrl(wedding.eventTitle, guestLink(entry)), "_blank", "noopener,noreferrer");
  }

  async function copyLink(entry: InvitationLibraryItemDTO) {
    try {
      await navigator.clipboard.writeText(guestLink(entry));
      setCopiedId(entry.id);
      onNotice(`Copied the link for “${entry.name}”. Sharing does not send a message or mark a guest invited.`);
      window.setTimeout(() => setCopiedId((current) => (current === entry.id ? null : current)), 2200);
    } catch {
      onNotice("Your browser blocked copying. Open the invitation preview and copy the address instead.", true);
    }
  }

  const removalEntry = removal ? items.find((item) => item.id === removal.id) : null;
  const removalCandidates = removalEntry ? candidatesFor(removalEntry) : [];

  const musicEditor = (
    <InvitationMusicEditor
      weddingId={wedding.id}
      music={setup.music}
      onChange={onMusicChange}
      disabled={disabled}
      onUploadingChange={onMusicUploadingChange}
      variant="inline"
    />
  );

  return (
    <section aria-label="Invitation library" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center"><h3 className="font-serif text-lg font-bold text-stone-900">Invitations</h3>
            <HelpTip label="Invitation library">
              Internal names are only visible to event organizers. Guests see the public event or ceremony name and the invitation file. Each invitation keeps a stable link even when you replace its file. The photo envelope uses the first couple photo as its cover; add other files for additional cards. Images and PDFs: up to 20 MB. MP4 or WebM: up to 20 MB.
            </HelpTip>
          </div>
          <p className="text-xs text-stone-500">Create an invitation or upload your own for the full wedding or a ceremony.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isWedding && (
            <button
              type="button"
              disabled={disabled || adding || creatingFromTemplate || items.length >= 50}
              onClick={() => setCreatingFromTemplate(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              <Sparkles size={16} /> Create from template
            </button>
          )}
          <button
            type="button"
            disabled={disabled || adding || creatingFromTemplate || items.length >= 50}
            onClick={() => {
              setAdding(true);
              setError("");
              const firstCeremony = setup.subEvents[0]?.id;
              setNewTarget(isWedding && !items.some((item) => item.target === "overall") ? "overall" : firstCeremony || "overall");
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Upload invitation
          </button>
        </div>
      </div>

      {creatingFromTemplate && (
        <InvitationTemplateComposer
          wedding={wedding}
          setup={setup}
          disabled={disabled}
          onAdd={addGeneratedInvitation}
          onRenderingChange={onUploadingChange}
          onClose={() => setCreatingFromTemplate(false)}
        />
      )}

      {adding && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/40 p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-emerald-950">New invitation</p>
            {uploadingId === "new" && (
              <span role="status" className="inline-flex items-center gap-1.5 text-xs text-emerald-800">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading…
              </span>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-stone-700">
              Internal name
              <input
                value={newName}
                maxLength={80}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. Family invitation"
                aria-label="Internal invitation name"
                className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base sm:text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-stone-700">
              For
              <select
                value={newTarget}
                onChange={(event) => setNewTarget(event.target.value)}
                aria-label="Invitation association"
                className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base sm:text-sm"
              >
                <option value="overall">Overall event</option>
                {setup.subEvents.map((sub) => (
                  <option key={sub.id} value={sub.id}>{sub.name || "Ceremony"}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900">
            <Upload className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{newFile ? newFile.name : "Choose image, PDF or video"}</span>
            <input
              type="file"
              accept={INVITATION_FILE_ACCEPT}
              disabled={disabled}
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                event.target.value = "";
                setNewFile(file);
              }}
              className="sr-only"
            />
          </label>
          <p className="text-[11px] text-stone-500">JPG, PNG, WebP, GIF or PDF up to 20 MB. MP4 or WebM video up to 20 MB.</p>
          {newFile && musicEditor}
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void addInvitation()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {uploadingId === "new" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {uploadingId === "new" ? "Uploading…" : "Add to library"}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => { setAdding(false); setError(""); setNewFile(null); }}
              className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!adding && items.length > 0 && musicEditor}

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-xs text-stone-600">
          No invitations yet.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((entry) => {
            const isUploading = uploadingId === entry.id;
            return (
              <li key={entry.id} className={`rounded-2xl border p-3 space-y-2.5 ${entry.isDefault ? "border-emerald-300 bg-emerald-50/40" : "border-stone-200 bg-white"}`}>
                <div className="flex items-start gap-3">
                  <Thumb asset={entry.asset} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-stone-900">{entry.name}</p>
                    <p className="mt-1 truncate text-xs text-stone-500" title={entry.asset.name}>{entry.asset.name}</p>
                    <div className="mt-2 flex flex-wrap gap-1 text-[11px] font-medium">
                      <span className="rounded-full bg-stone-100 px-2 py-1 text-stone-700">{fileKind(entry.asset.mime)}</span>
                      <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-900">{targetLabel(entry.target)}</span>
                      {entry.isDefault && <span className="rounded-full bg-emerald-800 px-2 py-1 text-white">{entry.locked ? "Cover · Default" : "Default"}</span>}
                    </div>
                  </div>
                  <details className="relative shrink-0">
                    <summary aria-label={`Actions for ${entry.name}`} className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-xl text-stone-600 hover:bg-emerald-100 [&::-webkit-details-marker]:hidden"><Ellipsis size={20}/></summary>
                    <div className="absolute right-0 z-30 w-48 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl" onClick={event => {
                      if ((event.target as HTMLElement).closest("button")) event.currentTarget.closest("details")?.removeAttribute("open");
                    }}>
                      <button type="button" disabled={disabled} onClick={() => onPreview(entry.linkKey)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50 disabled:opacity-40"><Eye size={16}/>Preview</button>
                      <button type="button" disabled={disabled || draftDirty} title={draftDirty ? "Save changes before copying the guest link" : "Copy guest invitation link"} onClick={() => void copyLink(entry)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50 disabled:opacity-40">{copiedId === entry.id ? <Check size={16}/> : <Copy size={16}/>}Copy link</button>
                      <button type="button" disabled={disabled || draftDirty} title={draftDirty ? "Save changes before sharing the guest link" : undefined} onClick={() => shareOnWhatsApp(entry)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50 disabled:opacity-40"><MessageCircle size={16}/>Share on WhatsApp</button>
                      <a href={`/api/media/${entry.asset.id}`} download={entry.asset.name} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50"><Download size={16}/>Download</a>
                      <button type="button" disabled={disabled} onClick={() => setEditingId(editingId === entry.id ? null : entry.id)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50 disabled:opacity-40"><Pencil size={16}/>Edit details</button>
                      {!entry.locked && <>
                        {!entry.isDefault && <button type="button" disabled={disabled || (photoMode && entry.target === "overall")} onClick={() => makeDefault(entry)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-emerald-50 disabled:opacity-40"><Check size={16}/>Make default</button>}
                        <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm hover:bg-emerald-50 focus-within:ring-2 focus-within:ring-emerald-600 ${disabled ? "opacity-40" : ""}`}>
                          {isUploading ? <Loader2 size={16} className="animate-spin"/> : <Upload size={16}/>}Replace file
                          <input type="file" aria-label={`Replace file for ${entry.name}`} accept={INVITATION_FILE_ACCEPT} disabled={disabled} className="sr-only" onChange={event => {
                            const file = event.target.files?.[0]; event.target.value = "";
                            event.currentTarget.closest("details")?.removeAttribute("open");
                            if (file) void replaceInvitation(entry, file);
                          }}/>
                        </label>
                        <button type="button" disabled={disabled} onClick={() => requestRemove(entry)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 size={16}/>Remove</button>
                      </>}
                    </div>
                  </details>
                </div>
                {editingId === entry.id && <div className="space-y-2 border-t border-emerald-100 pt-3">
                  <label className="block text-xs font-semibold text-stone-700">Internal name
                    <input value={entry.name} maxLength={80} disabled={disabled} aria-label={`Internal name for ${entry.publicTitle} invitation`} onChange={event => renameInvitation(entry.id, event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base"/>
                  </label>
                  {!entry.locked && <label className="block text-xs font-semibold text-stone-700">For
                    <select value={entry.target} disabled={disabled} aria-label={`Association for ${entry.name}`} onChange={event => changeTarget(entry, event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base">
                      <option value="overall">Overall event</option>
                      {setup.subEvents.map(sub => <option key={sub.id} value={sub.id}>{sub.name || "Ceremony"}</option>)}
                    </select>
                  </label>}
                  <button type="button" onClick={() => setEditingId(null)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-emerald-800">Done</button>
                </div>}

                {removalEntry?.id === entry.id && (
                  <div role="group" aria-label={`Remove default invitation ${entry.name}`} className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs">
                    <p className="font-semibold text-amber-950">
                      “{entry.name}” is the default for {targetLabel(entry.target)}. Choose a replacement or clear the default.
                    </p>
                    {removalCandidates.length > 0 && (
                      <label className="block font-semibold text-amber-950">
                        Replacement
                        <select
                          value={removal?.replacementId || ""}
                          onChange={(event) => setRemoval({ id: entry.id, replacementId: event.target.value })}
                          className="mt-1 min-h-11 w-full rounded-lg border border-amber-300 bg-white px-2 text-xs"
                        >
                          <option value="">Choose replacement…</option>
                          {removalCandidates.map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {removalCandidates.length > 0 && (
                        <button
                          type="button"
                          onClick={() => confirmRemove(true)}
                          className="min-h-11 rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white"
                        >
                          Remove &amp; use replacement
                        </button>
                      )}
                      {!(entry.target === "overall" && removalCandidates.length > 0) && (
                        <button
                          type="button"
                          onClick={() => confirmRemove(false)}
                          className="min-h-11 rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-950"
                        >
                          {entry.target === "overall" ? "Clear overall default" : "Use overall invitation"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setRemoval(null); setError(""); }}
                        className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {error && !adding && !removal && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>
      )}
      {uploadingId && uploadingId !== "new" && (
        <p role="status" className="text-xs text-emerald-800">Uploading replacement file…</p>
      )}
    </section>
  );
}
