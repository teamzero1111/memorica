"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Eye,
  FileText,
  Heart,
  Loader2,
  Mail,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { InvitationLibraryItemDTO, WeddingDTO, encodeUserHintHeader } from "@/lib/types";
import type { EventSetup, EventMedia, SubEvent } from "@/lib/event-setup";
import { missingEventDetails, overallInvitationCard, usesOverallInvitation } from "@/lib/event-setup";
import { prepareInvitationPhoto } from "@/lib/prepare-invitation-photo";
import InvitationVideo from "@/components/invitations/InvitationVideo";
import PhotoInvitationEditor from "@/components/invitations/PhotoInvitationEditor";
import InvitationLibraryEditor from "@/components/invitations/InvitationLibraryEditor";
import InvitationMusicEditor from "@/components/invitations/InvitationMusicEditor";
import InvitationPreview from "@/components/invitations/InvitationPreview";
import type { InvitationPreviewModel } from "@/lib/invitation-preview";
import DateInput from "./DateInput";

const InvitationPdf = dynamic(() => import("@/components/invitations/InvitationPdf"), {
  ssr: false,
  loading: () => <p role="status" className="rounded-xl bg-stone-50 p-6 text-center text-sm text-stone-600">Preparing your invitation…</p>,
});

function reconcileLibrary(
  items: InvitationLibraryItemDTO[],
  setup: EventSetup,
  eventTitle: string
): InvitationLibraryItemDTO[] {
  let changed = false;
  const subMap = new Map(setup.subEvents.map((sub) => [sub.id, sub]));
  let out = items
    .map((item) => {
      if (item.target !== "overall" && !subMap.has(item.target)) {
        changed = true;
        return null;
      }
      const publicTitle =
        item.target === "overall"
          ? eventTitle
          : subMap.get(item.target)?.name?.trim() || eventTitle;
      if (item.publicTitle !== publicTitle) {
        changed = true;
        return { ...item, publicTitle };
      }
      return item;
    })
    .filter((item): item is InvitationLibraryItemDTO => Boolean(item));

  if (setup.invitationDesign === "photo-envelope") {
    const cover = setup.photos[0];
    if (cover) {
      const index = out.findIndex((item) => item.locked || item.linkKey === "overall" ||
        (item.target === "overall" && item.isDefault));
      if (index >= 0) {
        const current = out[index];
        const name = current.name?.trim() || "Overall envelope cover";
        const needsCover =
          current.locked !== true ||
          current.target !== "overall" ||
          current.isDefault !== true ||
          current.asset.id !== cover.id ||
          current.asset.name !== cover.name ||
          current.asset.mime !== cover.mime ||
          current.name !== name;
        const hasDuplicateDefault = out.some(
          (item) =>
            item.target === "overall" &&
            item.id !== current.id &&
            item.isDefault
        );
        if (needsCover || hasDuplicateDefault) {
          changed = true;
          out = out.map((item, itemIndex) => {
            if (itemIndex === index) {
              return {
                ...item,
                name,
                target: "overall",
                isDefault: true,
                locked: true,
                asset: cover,
              };
            }
            return item.target === "overall" && item.isDefault
              ? { ...item, isDefault: false }
              : item;
          });
        }
      } else {
        changed = true;
        out = [
          {
            id: "overall",
            linkKey: "overall",
            name: "Overall envelope cover",
            asset: cover,
            target: "overall",
            isDefault: true,
            publicTitle: eventTitle,
            locked: true,
          },
          ...out.map((item) =>
            item.target === "overall" && item.isDefault
              ? { ...item, isDefault: false }
              : item
          ),
        ];
      }
    } else if (out.some((item) => item.locked)) {
      changed = true;
      out = out.filter((item) => !item.locked);
    }
  } else if (out.some((item) => item.locked)) {
    changed = true;
    out = out.map((item) => (item.locked ? { ...item, locked: false } : item));
  }

  return changed ? out : items;
}

function applyLibraryToSetup(
  prev: EventSetup,
  items: InvitationLibraryItemDTO[]
): EventSetup {
  const overallDefault = items.find(
    (item) => item.target === "overall" && item.isDefault
  );
  const nextCard =
    prev.invitationDesign === "photo-envelope"
      ? prev.photos[0] || null
      : overallDefault?.asset || null;
  let changed = (prev.card?.id || null) !== (nextCard?.id || null);
  const nextSubEvents = prev.subEvents.map((sub) => {
    const def = items.find(
      (item) => item.target === sub.id && item.isDefault
    );
    const subCard = def?.asset || null;
    const useOverall = !def;
    if (
      (sub.card?.id || null) === (subCard?.id || null) &&
      Boolean(sub.useOverallInvitation) === useOverall
    ) {
      return sub;
    }
    changed = true;
    return { ...sub, card: subCard, useOverallInvitation: useOverall };
  });
  if (!changed) return prev;
  return { ...prev, card: nextCard, subEvents: nextSubEvents };
}

export function MediaPreview({ asset, autoPlay = false }: { asset: EventMedia; autoPlay?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false);
  const url = `/api/media/${asset.id}`;
  useEffect(() => {
    setImgFailed(false);
  }, [asset.id]);
  if (asset.mime.startsWith("image/")) {
    if (imgFailed) {
      return (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">Preview unavailable for {asset.name}</p>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-block font-semibold text-emerald-800 underline"
          >
            Open uploaded card
          </a>
        </div>
      );
    }
    return (
      <img
        src={url}
        alt={asset.name}
        onError={() => setImgFailed(true)}
        className="max-h-80 w-full rounded-xl object-contain bg-stone-50"
      />
    );
  }
  if (asset.mime.startsWith("video/")) {
    return <InvitationVideo asset={asset} autoPlay={autoPlay}/>;
  }
  if (asset.mime === "application/pdf") return <InvitationPdf key={asset.id} asset={asset}/>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm font-semibold text-rose-700 underline hover:bg-emerald-50"
    >
      <FileText className="h-4 w-4 shrink-0" />
      <span>View PDF invitation: {asset.name}</span>
    </a>
  );
}

type SetupStepId = "couple" | "ceremonies" | "invitation";

export default function EventSetupForm({
  wedding,
  onSaved,
  onInvite,
  mode = "details",
}: {
  wedding: WeddingDTO;
  onSaved: (event: WeddingDTO) => void;
  onInvite: () => void;
  onNext?: () => void;
  mode?: "details" | "invitations";
}) {
  const { user } = useAuth();
  const [setup, setSetup] = useState<EventSetup>(() => ({...wedding.setup, invitationDesign:wedding.setup.invitationDesign || (wedding.eventType === "Wedding" && !wedding.setup.card ? "photo-envelope" as const : "uploaded" as const)}));
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [musicUploading, setMusicUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const [libraryItems, setLibraryItems] = useState<InvitationLibraryItemDTO[] | null>(null);
  const [clearedTargets, setClearedTargets] = useState<string[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState("");
  const [libraryDirty, setLibraryDirty] = useState(false);
  const [previewKey, setPreviewKey] = useState("overall");
  const [previewOpen, setPreviewOpen] = useState(false);

  const hasUnsavedChanges = libraryDirty || JSON.stringify(setup) !== JSON.stringify({ ...wedding.setup,
    invitationDesign: wedding.setup.invitationDesign || (wedding.eventType === "Wedding" && !wedding.setup.card ? "photo-envelope" : "uploaded") });
  const isWedding = wedding.eventType === "Wedding";
  const initialStep: SetupStepId =
    mode === "invitations"
      ? "invitation"
      : isWedding && !(wedding.setup.groomName.trim() && wedding.setup.brideName.trim())
      ? "couple"
      : "invitation";
  const [activeStep, setActiveStep] = useState<SetupStepId>(initialStep);

  const prevWeddingId = useRef(wedding.id);
  const prevWeddingUpdatedAt = useRef(wedding.updatedAt);
  const stepRefs = useRef<Partial<Record<SetupStepId, HTMLDivElement | null>>>({});

  useEffect(() => {
    const weddingChanged = prevWeddingId.current !== wedding.id;
    const serverUpdated = prevWeddingUpdatedAt.current !== wedding.updatedAt;

    if (weddingChanged) {
      prevWeddingId.current = wedding.id;
      prevWeddingUpdatedAt.current = wedding.updatedAt;
      setSetup({...wedding.setup,invitationDesign:wedding.setup.invitationDesign || (wedding.eventType === "Wedding" && !wedding.setup.card ? "photo-envelope" : "uploaded")});
      return;
    }

    if (!serverUpdated) {
      return;
    }

    prevWeddingUpdatedAt.current = wedding.updatedAt;
    setSetup((prev) =>
      mode === "details"
        ? {...wedding.setup,invitationDesign:wedding.setup.invitationDesign || (wedding.eventType === "Wedding" && !wedding.setup.card ? "photo-envelope" as const : "uploaded" as const)}
        : {
            ...prev,
            groomName: wedding.setup.groomName,
            brideName: wedding.setup.brideName,
          }
    );
  }, [wedding, mode]);

  const missing = missingEventDetails({
    ...wedding,
    setup,
  });
  const coupleDone =
    !isWedding ||
    Boolean(setup.groomName.trim() && setup.brideName.trim());
  const breakdownDone =
    setup.subEvents.length > 0 &&
    !missing.some((item) => item.startsWith("Sub-event"));
  const invitationDone = !missing.some((item) => /invitation/i.test(item));
  const completedEssentials =
    (isWedding ? Number(coupleDone) : 0) + Number(invitationDone);
  const totalEssentials = isWedding ? 2 : 1;

  const steps: Array<{
    id: SetupStepId;
    number: number;
    mobileLabel: string;
    shortTitle: string;
    title: string;
    summary: string;
    done: boolean;
    optional: boolean;
    icon: typeof Heart;
  }> = [
    ...(isWedding
      ? [
          {
            id: "couple" as SetupStepId,
            number: 1,
            mobileLabel: "Couple",
            shortTitle: "Couple",
            title: "The couple & family blessings",
            summary: coupleDone
              ? `${setup.groomName.trim()} & ${setup.brideName.trim()}${
                  setup.coupleHashtag ? ` · ${setup.coupleHashtag}` : ""
                }`
              : "Add groom’s and bride’s names (parents & hashtags optional)",
            done: coupleDone,
            optional: false,
            icon: Heart,
          },
        ]
      : []),
    {
      id: "ceremonies" as SetupStepId,
      number: isWedding ? 2 : 1,
      mobileLabel: "Events",
      shortTitle: "Event breakup",
      title: "Break down your event",
      summary: setup.subEvents.length
        ? `${setup.subEvents.length} ceremon${setup.subEvents.length === 1 ? "y" : "ies"}: ${setup.subEvents.map(sub => sub.name || "Untitled").join(", ")}`
        : "Optional · Add custom ceremonies, or keep one overall event",
      done: breakdownDone,
      optional: true,
      icon: Calendar,
    },
    {
      id: "invitation" as SetupStepId,
      number: isWedding ? 3 : 2,
      mobileLabel: "Card",
      shortTitle: "Invitation",
      title: "Your invitation",
      summary: invitationDone
        ? `Overall invitation and ceremony choices ready${setup.music ? " · Background music added" : ""}`
        : "Create from photos or upload your existing invitation",
      done: invitationDone,
      optional: false,
      icon: Mail,
    },
  ];

  const inputClass =
    "mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm focus:border-rose-600 focus:outline-none";

  function goToStep(stepId: SetupStepId) {
    setActiveStep(stepId);
    requestAnimationFrame(() => {
      stepRefs.current[stepId]?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "nearest",
      });
    });
  }

  const loadLibrary = useCallback(async (showLoading = true) => {
    if (showLoading) setLibraryLoading(true);
    try {
      const response = await fetch(`/api/weddings/${wedding.id}/invitations`, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { ...encodeUserHintHeader(user) },
      });
      const data = (await response.json().catch(() => ({}))) as {
        items?: InvitationLibraryItemDTO[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.items)) {
        throw new Error(data.error || "Unable to load the invitation library.");
      }
      const items = data.items;
      setLibraryItems(items);
      setClearedTargets([]);
      setLibraryDirty(false);
      setLibraryError("");
      setPreviewKey((prev) =>
        items.some((item) => item.linkKey === prev)
          ? prev
          : items.find((item) => item.target === "overall" && item.isDefault)?.linkKey ||
            items[0]?.linkKey ||
            "overall"
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to load the invitation library.";
      setLibraryError(message);
      if (showLoading) setLibraryItems(null);
    } finally {
      if (showLoading) setLibraryLoading(false);
    }
  }, [wedding.id]);

  useEffect(() => {
    void loadLibrary(true);
  }, [loadLibrary]);

  useEffect(() => {
    if (!libraryItems) return;
    const reconciled = reconcileLibrary(libraryItems, setup, wedding.eventTitle);
    if (reconciled !== libraryItems) setLibraryItems(reconciled);
    setSetup((prev) => applyLibraryToSetup(prev, reconciled));
  }, [setup.invitationDesign, setup.photos, setup.subEvents, wedding.eventTitle, libraryItems]);

  function handleLibraryChange(
    nextItems: InvitationLibraryItemDTO[],
    nextCleared: string[] = clearedTargets,
    useUploadedDesign = false
  ) {
    setLibraryItems(nextItems);
    setClearedTargets(nextCleared);
    setLibraryDirty(true);
    setPreviewKey((prev) =>
      nextItems.some((item) => item.linkKey === prev)
        ? prev
        : nextItems.find((item) => item.target === "overall" && item.isDefault)?.linkKey ||
          nextItems[0]?.linkKey ||
          "overall"
    );
    setSetup((prev) => applyLibraryToSetup(
      useUploadedDesign ? { ...prev, invitationDesign: "uploaded" } : prev,
      nextItems
    ));
  }

  function changeSub(id: string, update: Partial<SubEvent>) {
    setSetup((prev) => ({
      ...prev,
      subEvents: prev.subEvents.map((sub) =>
        sub.id === id ? { ...sub, ...update } : sub
      ),
    }));
  }

  async function uploadPhotos(selectedFiles: File[]) {
    if (!selectedFiles.length) return;
    setUploading(true);
    setNotice("");
    setError(false);
    try {
      if (setup.photos.length + selectedFiles.length > 8) {
        throw new Error("You can add up to 8 couple photos.");
      }
      const assets: EventMedia[] = [];
      for (const originalFile of selectedFiles) {
        if (
          originalFile.type &&
          !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
            originalFile.type
          )
        ) {
          throw new Error("Choose JPG, PNG, WebP or GIF couple photos.");
        }
        const file = await prepareInvitationPhoto(originalFile);
        if (file.size === 0) {
          throw new Error("The selected file is empty. Please choose another file.");
        }
        if (file.size > 20 * 1024 * 1024) {
          throw new Error("Each file must be under 20 MB.");
        }
        const form = new FormData();
        form.append("file", file);
        const response = await fetch(`/api/weddings/${wedding.id}/media`, {
          method: "POST",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
          body: form,
        });
        const data = (await response.json().catch(() => ({}))) as {
          asset?: EventMedia;
          error?: string;
        };
        if (!response.ok || !data.asset) {
          if (response.status === 413) {
            throw new Error("This file is too large to upload. Try a smaller file.");
          }
          throw new Error(
            data.error || `Upload failed (HTTP ${response.status}). Please try again.`
          );
        }
        assets.push(data.asset);
      }
      setSetup((prev) => ({ ...prev, photos: [...prev.photos, ...assets] }));
      setNotice(
        "Photos uploaded. Preview invitation and save changes to update your guest links."
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Upload failed.";
      setError(true);
      setNotice(errMsg);
      setUploading(false);
      return;
    }
    setUploading(false);
  }

  async function save(e: React.SyntheticEvent, advance = true) {
    e.preventDefault();
    if (musicUploading) {
      setError(true);
      setNotice("Wait for the background music upload to finish before saving.");
      return;
    }
    if (!libraryItems || libraryLoading) {
      setError(true); setNotice("Load your invitation library before saving. Please try again."); return;
    }
    if (advance && missing.length) return;
    setBusy(true);
    setNotice("");
    setError(false);
    try {
      const payloadSetup =
        mode === "invitations"
          ? {
              ...setup,
              groomName: wedding.setup.groomName,
              brideName: wedding.setup.brideName,
            }
          : setup;
      const invitations = libraryItems
        ? {
            items: libraryItems.map((item) => ({
              id: item.id,
              linkKey: item.linkKey,
              name: item.name,
              target: item.target,
              isDefault: item.isDefault,
              assetId: item.asset.id,
            })),
            clearedTargets,
          }
        : undefined;
      const response = await fetch(`/api/weddings/${wedding.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...encodeUserHintHeader(user),
        },
        body: JSON.stringify({
          setup: payloadSetup,
          ...(invitations ? { invitations } : {}),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        wedding?: WeddingDTO;
        error?: string;
      };
      if (!response.ok || !data.wedding) {
        throw new Error(data.error || "Could not save details.");
      }
      prevWeddingUpdatedAt.current = data.wedding.updatedAt;
      setSetup({
        ...data.wedding.setup,
        invitationDesign:
          data.wedding.setup.invitationDesign ||
          (data.wedding.eventType === "Wedding" && !data.wedding.setup.card
            ? "photo-envelope"
            : "uploaded"),
      });
      setClearedTargets([]);
      setLibraryDirty(false);
      onSaved(data.wedding);
      if (libraryItems) await loadLibrary(false);
      if (advance && !missingEventDetails(data.wedding).length) {
        onInvite();
        return;
      }
      setNotice(
        missingEventDetails(data.wedding).length
          ? `Draft saved. Still needed: ${missingEventDetails(data.wedding).join(
              "; "
            )}.`
          : mode === "invitations"
          ? "Invitation changes saved."
          : "Event details saved."
      );
    } catch (err) {
      setError(true);
      setNotice(
        err instanceof Error ? err.message : "Could not save details."
      );
    } finally {
      setBusy(false);
    }
  }

  const overallLibraryDefault = libraryItems?.find(
    (item) => item.target === "overall" && item.isDefault
  );

  const invitationControls = (
    <div className="space-y-5">
      {isWedding && (
        <fieldset disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems} className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold">
            Default invitation format
          </legend>
          <label className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${setup.invitationDesign === "photo-envelope" ? "border-emerald-600 bg-emerald-50" : "border-stone-200"}`}>
            <input
              type="radio"
              name={`invitation-design-${wedding.id}`}
              checked={setup.invitationDesign === "photo-envelope"}
              onChange={() => setSetup((prev) => ({ ...prev, invitationDesign: "photo-envelope" }))}
            />
            <span>
              <strong className="block text-sm">Photo envelope</strong>
              <small className="block pt-1 text-stone-500">Royal envelope · event details filled in for you</small>
            </span>
          </label>
          <label className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${setup.invitationDesign !== "photo-envelope" ? "border-emerald-600 bg-emerald-50" : "border-stone-200"}`}>
            <input
              type="radio"
              name={`invitation-design-${wedding.id}`}
              checked={setup.invitationDesign !== "photo-envelope"}
              onChange={() => setSetup((prev) => ({ ...prev, invitationDesign: "uploaded" }))}
            />
            <span>
              <strong className="block text-sm">Invitation card</strong>
              <small className="block pt-1 text-stone-500">Use a generated or uploaded card from the library</small>
            </span>
          </label>
        </fieldset>
      )}

      <InvitationMusicEditor
        weddingId={wedding.id}
        music={setup.music}
        onChange={(music) => setSetup((prev) => ({ ...prev, music }))}
        disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems}
        onUploadingChange={setMusicUploading}
      />

      {libraryError && !libraryItems ? (
        <div role="alert" className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{libraryError}</p>
          <button
            type="button"
            onClick={() => void loadLibrary(true)}
            className="min-h-11 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-800"
          >
            Try again
          </button>
        </div>
      ) : libraryLoading && !libraryItems ? (
        <p role="status" className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 text-sm text-emerald-900">
          Loading invitations…
        </p>
      ) : libraryItems ? (
        <>
          <InvitationLibraryEditor
            wedding={wedding}
            setup={setup}
            items={libraryItems}
            clearedTargets={clearedTargets}
            onChange={handleLibraryChange}
            busy={busy || uploading || musicUploading}
            onUploadingChange={setUploading}
            draftDirty={hasUnsavedChanges}
            onNotice={(text, isError) => {
              setNotice(text);
              setError(Boolean(isError));
            }}
            onPreview={(key) => {
              setPreviewKey(key);
              setPreviewOpen(true);
            }}
          />
          {libraryError && (
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {libraryError}{" "}
              <button type="button" onClick={() => void loadLibrary(false)} className="min-h-9 font-semibold underline">
                Refresh library
              </button>
            </p>
          )}
        </>
      ) : null}

      {(isWedding || setup.invitationDesign === "photo-envelope") && (
        <PhotoInvitationEditor
          wedding={wedding}
          setup={setup}
          onChange={(next) =>
            setSetup({
              ...next,
              invitationDesign:
                next.invitationDesign || setup.invitationDesign || "uploaded",
            })
          }
          onFiles={(files) => {
            void uploadPhotos(files);
          }}
          busy={busy || uploading || musicUploading}
        />
      )}

      {setup.subEvents.map((sub, index) => {
        const ceremonyDefault = libraryItems?.find(
          (item) => item.target === sub.id && item.isDefault
        );
        const useOverall = libraryItems
          ? !ceremonyDefault
          : usesOverallInvitation(setup, sub);
        return (
          <section key={sub.id} className="space-y-2 rounded-2xl border border-stone-200 p-4">
            <h3 className="font-semibold text-stone-900">
              {sub.name || `Ceremony ${index + 1}`}
            </h3>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={useOverall}
                disabled={busy || uploading || musicUploading || !libraryItems}
                className="h-5 w-5 accent-emerald-700"
                onChange={(event) => {
                  if (!libraryItems) return;
                  if (event.target.checked) {
                    const nextItems = libraryItems.map((item) =>
                      item.target === sub.id && item.isDefault
                        ? { ...item, isDefault: false }
                        : item
                    );
                    const nextCleared = Array.from(new Set([...clearedTargets, sub.id]));
                    handleLibraryChange(nextItems, nextCleared);
                    setNotice(
                      `${sub.name || "This ceremony"} will use the overall invitation. Save changes to apply it.`
                    );
                    setError(false);
                    return;
                  }
                  const candidate = libraryItems.find(
                    (item) => item.target === sub.id && !item.locked
                  );
                  if (!candidate) {
                    setError(true);
                    setNotice(
                      `Add an invitation for ${sub.name || "this ceremony"} in Invitations above, then choose it as the ceremony default.`
                    );
                    return;
                  }
                  const nextItems = libraryItems.map((item) =>
                    item.target === sub.id
                      ? { ...item, isDefault: item.id === candidate.id }
                      : item
                  );
                  handleLibraryChange(
                    nextItems,
                    clearedTargets.filter((target) => target !== sub.id)
                  );
                  setNotice(
                    `Uses “${candidate.name}” for ${sub.name || "this ceremony"}. Save changes to apply it.`
                  );
                  setError(false);
                }}
              />
              Use Overall Event Invitation
            </label>
            {useOverall ? (
              <p className="text-xs text-stone-500">
                {overallLibraryDefault || overallInvitationCard(setup)
                  ? `Uses “${overallLibraryDefault?.name || "the overall invitation"}” for this event.`
                  : "Add an overall invitation above to use it here."}
              </p>
            ) : (
              <p className="text-xs text-stone-500">
                Uses “{ceremonyDefault?.name}” for this ceremony.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );

  const previewChoices = libraryItems || [];
  const selectedPreviewItem =
    previewChoices.find((item) => item.linkKey === previewKey) ||
    previewChoices.find((item) => item.target === "overall" && item.isDefault) ||
    previewChoices[0];
  const previewCeremony =
    selectedPreviewItem && selectedPreviewItem.target !== "overall"
      ? setup.subEvents.find((sub) => sub.id === selectedPreviewItem.target)
      : null;
  const previewModel: InvitationPreviewModel = {
    eventTitle: wedding.eventTitle,
    eventType: wedding.eventType,
    date: wedding.date,
    endDate: wedding.endDate,
    venue: wedding.venue,
    description: wedding.description,
    setup,
    selectedInvitationKey: selectedPreviewItem?.linkKey || "overall",
    selectedInvitationTarget: selectedPreviewItem?.target || "overall",
    previewCard:
      selectedPreviewItem?.asset ||
      (selectedPreviewItem ? null : overallInvitationCard(setup)),
    previewTitle: selectedPreviewItem
      ? selectedPreviewItem.target === "overall"
        ? wedding.eventTitle
        : previewCeremony?.name?.trim() || wedding.eventTitle
      : overallInvitationCard(setup)
      ? wedding.eventTitle
      : null,
  };
  const previewControls = (
    <div className="flex flex-wrap items-center gap-2">
      {previewChoices.length > 1 && (
        <label className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stone-600">
          <span className="shrink-0">Preview</span>
          <select
            value={selectedPreviewItem?.linkKey || previewKey}
            onChange={(event) => setPreviewKey(event.target.value)}
            aria-label="Choose invitation to preview"
            className="min-h-11 max-w-[170px] rounded-xl border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800"
          >
            {previewChoices.map((item) => (
              <option key={item.id} value={item.linkKey}>
                {item.name} ·{" "}
                {item.target === "overall"
                  ? "Overall"
                  : setup.subEvents.find((sub) => sub.id === item.target)?.name || "Ceremony"}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems}
        onClick={() => setPreviewOpen(true)}
        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"
      >
        <Eye className="h-4 w-4" />
        Preview invitation
      </button>
    </div>
  );
  const previewModal = (
    <InvitationPreview
      event={previewModel}
      draft={hasUnsavedChanges}
      open={previewOpen}
      onOpenChange={setPreviewOpen}
      hideTrigger
      disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems}
      label="Preview invitation"
    />
  );

  // Compact mode for the "Share & WhatsApp" tab
  if (mode === "invitations") {
    return (
      <form
        onSubmit={(e) => {
          void save(e);
        }}
        className="rounded-3xl border border-rose-200 bg-white shadow-sm overflow-hidden"
      >
        <div className="border-b border-rose-100 bg-rose-50/50 p-5 sm:p-6 space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-widest text-rose-700">
            Invitation Cards
          </span>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-stone-900">Your invitations</h2>
        </div>
        <div className="p-5 sm:p-6 space-y-5">
          {invitationControls}
          <div className="space-y-3 border-t border-stone-100 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems}
                onClick={(e) => {
                  void save(e, false);
                }}
                className="rounded-xl bg-rose-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-50"
              >
                {uploading || musicUploading ? "Uploading…" : busy ? "Saving…" : "Save invitation changes"}
              </button>
              {previewControls}
            </div>
            {hasUnsavedChanges && (
              <p role="status" className="text-xs font-medium text-amber-800">
                Unsaved invitation changes — preview is up to date, save to apply them.
              </p>
            )}
            {notice && (
              <p
                role={error ? "alert" : "status"}
                className={`text-sm ${error ? "text-red-700" : "text-emerald-800"}`}
              >
                {notice}
              </p>
            )}
            {previewModal}
          </div>
        </div>
      </form>
    );
  }

  // Full Connected Setup Journey (mode === "details")
  return (
    <form
      onSubmit={(e) => {
        void save(e);
      }}
      className="rounded-3xl border border-rose-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Unified Header + Connected Horizontal Milestone Stepper */}
      <div className="border-b border-rose-100 bg-gradient-to-br from-rose-50/70 via-white to-amber-50/40 p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-rose-700">
              CELEBRATION SETUP JOURNEY
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
              Prepare your celebration in {steps.length} connected steps
            </h2>
            <p className="text-xs sm:text-sm text-stone-600">
              Follow the guided steps below — save a draft anytime, and unlock
              guest invitations once the essentials are complete.
            </p>
          </div>
          <span
            className={`self-start sm:self-center inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 ${
              missing.length === 0
                ? "border-emerald-300 bg-emerald-100 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {missing.length === 0 ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Ready to Invite
              </>
            ) : (
              `${completedEssentials} of ${totalEssentials} essentials complete`
            )}
          </span>
        </div>

        {/* Connected Horizontal Stepper Bar */}
        <nav
          aria-label="Setup steps"
          className="flex items-center justify-between gap-1 sm:gap-2 pt-1"
        >
          {steps.map((step, idx) => {
            const isActive = activeStep === step.id;
            const isLast = idx === steps.length - 1;
            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => goToStep(step.id)}
                  aria-current={isActive ? "step" : undefined}
                  className={`group flex items-center gap-2 rounded-2xl px-2.5 sm:px-3.5 py-2 text-left transition min-h-[44px] ${
                    isActive
                      ? "bg-white border border-emerald-300 shadow-sm"
                      : "hover:bg-white/70"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                      step.done
                        ? "bg-emerald-700 text-white"
                        : isActive
                        ? "border-2 border-emerald-700 bg-emerald-50 text-emerald-900"
                        : "border border-stone-300 bg-white text-stone-500"
                    }`}
                  >
                    {step.done ? <Check className="h-4 w-4" /> : step.number}
                  </span>
                  <span className="min-w-0 hidden sm:block">
                    <span
                      className={`block text-xs font-bold leading-tight ${
                        isActive
                          ? "text-emerald-950"
                          : step.done
                          ? "text-stone-800"
                          : "text-stone-600"
                      }`}
                    >
                      {step.shortTitle}
                    </span>
                    <span className="block text-[10px] text-stone-500">
                      {step.done
                        ? "Done"
                        : step.optional
                        ? "Optional"
                        : "Required"}
                    </span>
                  </span>
                  <span className="sm:hidden text-[11px] font-bold text-stone-800 whitespace-nowrap">
                    {step.mobileLabel}
                  </span>
                </button>
                {!isLast && (
                  <div
                    aria-hidden="true"
                    className={`h-0.5 flex-1 rounded-full transition-colors ${
                      step.done ? "bg-emerald-500" : "bg-stone-200"
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Connected Vertical Timeline Spine */}
      <div className="p-4 sm:p-7">
        <div className="relative">
          {steps.map((step, idx) => {
            const isActive = activeStep === step.id;
            const prevStep = idx > 0 ? steps[idx - 1] : null;
            const nextStep = idx < steps.length - 1 ? steps[idx + 1] : null;

            return (
              <div
                key={step.id}
                ref={(el) => {
                  stepRefs.current[step.id] = el;
                }}
                className="relative flex gap-3 sm:gap-5 pb-6 scroll-mt-24"
              >
                {/* Left Vertical Connector Rail + Step Node */}
                <div className="flex flex-col items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => goToStep(step.id)}
                    aria-label={`Jump to Step ${step.number}: ${step.title}`}
                    className={`relative z-10 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-xs sm:text-sm font-bold transition ${
                      step.done
                        ? "bg-emerald-700 text-white shadow-sm"
                        : isActive
                        ? "border-2 border-emerald-700 bg-white text-emerald-900 ring-4 ring-emerald-100"
                        : "border-2 border-stone-300 bg-white text-stone-500 hover:border-emerald-400"
                    }`}
                  >
                    {step.done ? <Check className="h-4 w-4" /> : step.number}
                  </button>
                  <div
                    aria-hidden="true"
                    className={`w-0.5 flex-1 mt-1.5 rounded-full transition-colors ${
                      step.done ? "bg-emerald-400" : "bg-stone-200"
                    }`}
                  />
                </div>

                {/* Right Connected Step Panel */}
                <div
                  className={`flex-1 min-w-0 rounded-2xl border transition-all ${
                    isActive
                      ? "border-emerald-300 bg-white shadow-sm ring-1 ring-emerald-100"
                      : step.done
                      ? "border-emerald-200/80 bg-emerald-50/30 hover:bg-emerald-50/50"
                      : "border-stone-200 bg-stone-50/50 hover:bg-white"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isActive}
                    onClick={() => setActiveStep(step.id)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4 text-left"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-rose-700">
                          Step {step.number} of {steps.length}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            step.done
                              ? "bg-emerald-100 text-emerald-800"
                              : step.optional
                              ? "bg-stone-100 text-stone-600"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {step.done
                            ? "✓ Complete"
                            : step.optional
                            ? "Optional"
                            : "Required"}
                        </span>
                      </div>
                      <h3 className="font-serif text-base sm:text-lg font-bold text-stone-900">
                        {step.title}
                      </h3>
                      {!isActive && (
                        <p className="text-xs text-stone-500 truncate">
                          {step.summary}
                        </p>
                      )}
                    </div>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-stone-400 transition-transform ${
                        isActive ? "rotate-180 text-emerald-700" : ""
                      }`}
                    />
                  </button>

                  {isActive && (
                    <div className="border-t border-stone-100 px-4 py-4 sm:px-5 sm:py-5 space-y-5">
                      {/* STEP 1: COUPLE & FAMILY */}
                      {step.id === "couple" && (
                        <>
                          <div className="grid sm:grid-cols-2 gap-4">
                            {(
                              [
                                ["groomName", "Groom’s name", "e.g. Aarav"],
                                ["brideName", "Bride’s name", "e.g. Diya"],
                              ] as const
                            ).map(([key, label, placeholder]) => (
                              <label
                                key={key}
                                className="text-sm font-medium text-stone-800"
                              >
                                {label} *
                                <input
                                  value={setup[key]}
                                  maxLength={160}
                                  placeholder={placeholder}
                                  onChange={(e) =>
                                    setSetup(prev => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  className={inputClass}
                                />
                              </label>
                            ))}
                          </div>
                          <p className="text-xs text-stone-500">
                            Only the groom’s and bride’s names are required.
                            Parents’ blessings and wedding hashtags are
                            optional.
                          </p>
                          <details className="rounded-xl border border-rose-100 bg-rose-50/30 p-3.5">
                            <summary className="cursor-pointer text-xs font-semibold text-rose-800">
                              + Add parents’ names &amp; couple hashtags
                              (optional)
                            </summary>
                            <div className="grid sm:grid-cols-2 gap-3.5 pt-3">
                              {(
                                [
                                  ["partnerOneMother", "Groom’s mother"],
                                  ["partnerOneFather", "Groom’s father"],
                                  ["partnerTwoMother", "Bride’s mother"],
                                  ["partnerTwoFather", "Bride’s father"],
                                  [
                                    "coupleHashtag",
                                    "Wedding hashtag for the couple",
                                  ],
                                  ["otherHashtags", "Other wedding hashtags"],
                                ] as const
                              ).map(([key, label]) => (
                                <label
                                  key={key}
                                  className="text-xs font-medium text-stone-700"
                                >
                                  {label}
                                  <input
                                    value={setup[key]}
                                    maxLength={500}
                                    onChange={(e) =>
                                      setSetup(prev => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder={
                                      key.includes("Hashtag")
                                        ? "#AaravWedsDiya"
                                        : "Full name"
                                    }
                                    className={inputClass}
                                  />
                                </label>
                              ))}
                            </div>
                          </details>
                        </>
                      )}

                      {/* STEP 2: MOOD & CEREMONY TIMELINE */}
                      {step.id === "ceremonies" && (
                        <>
                          {/* Connected Mini Ceremony Timeline */}
                          {!setup.subEvents.length ? (
                            <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 p-4 text-xs text-stone-500 flex items-center gap-2.5">
                              <Calendar className="h-4 w-4 text-stone-400 shrink-0" />
                              <span>
                                No ceremonies added. Keep one overall event, or
                                add a custom ceremony below.
                              </span>
                            </div>
                          ) : (
                            <div className="relative pl-5 space-y-4">
                              <div
                                aria-hidden="true"
                                className="absolute left-[7px] top-3 bottom-3 w-0.5 bg-amber-300"
                              />
                              {setup.subEvents.map((sub, subIdx) => (
                                <div key={sub.id} className="relative">
                                  <span
                                    aria-hidden="true"
                                    className="absolute -left-5 top-4 h-3.5 w-3.5 rounded-full border-2 border-amber-600 bg-amber-100"
                                  />
                                  <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4 space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-bold uppercase tracking-wider text-amber-900">
                                        Ceremony {subIdx + 1}
                                        {sub.name ? ` · ${sub.name}` : ""}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSetup(prev => ({
                                            ...prev,
                                            subEvents: prev.subEvents.filter(
                                              (item) => item.id !== sub.id
                                            ),
                                          }))
                                        }
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Remove
                                      </button>
                                    </div>
                                    <label className="block text-xs font-semibold text-stone-700">
                                      Ceremony / Function Name *
                                      <input
                                        value={sub.name}
                                        maxLength={160}
                                        onChange={(e) =>
                                          changeSub(sub.id, {
                                            name: e.target.value,
                                          })
                                        }
                                        placeholder="e.g. Haldi, Mehndi, Sangeet"
                                        className={inputClass}
                                      />
                                    </label>
                                    <div className="grid sm:grid-cols-2 gap-3">
                                      <label className="block text-xs font-semibold text-stone-700">
                                        From date &amp; time *
                                        <DateInput
                                          type="datetime-local"
                                          min={`${wedding.date.slice(
                                            0,
                                            10
                                          )}T00:00`}
                                          max={`${(
                                            wedding.endDate || wedding.date
                                          ).slice(0, 10)}T23:59`}
                                          value={sub.from}
                                          onChange={(e) =>
                                            changeSub(sub.id, {
                                              from: e.target.value,
                                              ...(sub.to &&
                                              sub.to < e.target.value
                                                ? { to: e.target.value }
                                                : {}),
                                            })
                                          }
                                          className={inputClass}
                                        />
                                      </label>
                                      <label className="block text-xs font-semibold text-stone-700">
                                        To date &amp; time *
                                        <DateInput
                                          type="datetime-local"
                                          min={
                                            sub.from ||
                                            `${wedding.date.slice(0, 10)}T00:00`
                                          }
                                          max={`${(
                                            wedding.endDate || wedding.date
                                          ).slice(0, 10)}T23:59`}
                                          value={sub.to}
                                          onChange={(e) =>
                                            changeSub(sub.id, {
                                              to: e.target.value,
                                            })
                                          }
                                          className={inputClass}
                                        />
                                      </label>
                                    </div>
                                    <label className="block text-xs font-semibold text-stone-700">
                                      Dress code, venue lawn or remarks
                                      <textarea
                                        rows={2}
                                        maxLength={2000}
                                        value={sub.remarks}
                                        onChange={(e) =>
                                          changeSub(sub.id, {
                                            remarks: e.target.value,
                                          })
                                        }
                                        placeholder="Venue, dress code, or anything guests should know"
                                        className={inputClass}
                                      />
                                    </label>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={setup.subEvents.length >= 50}
                            onClick={() =>
                              setSetup(prev => ({
                                ...prev,
                                subEvents: [
                                  ...prev.subEvents,
                                  {
                                    id: crypto.randomUUID(),
                                    name: "",
                                    from: "",
                                    to: "",
                                    remarks: "",
                                    card: null,
                                    useOverallInvitation: true,
                                  },
                                ],
                              }))
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add custom ceremony
                          </button>
                        </>
                      )}

                      {/* STEP 3: INVITATION DETAILS */}
                      {step.id === "invitation" && invitationControls}

                      {/* Connected Step Navigation Footer */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-100">
                        {prevStep ? (
                          <button
                            type="button"
                            onClick={() => goToStep(prevStep.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back: {prevStep.shortTitle}
                          </button>
                        ) : (
                          <span className="text-[11px] text-stone-400">
                            Save a draft anytime below
                          </span>
                        )}
                        {nextStep && (
                          <button
                            type="button"
                            onClick={() => goToStep(nextStep.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800"
                          >
                            Continue: {nextStep.shortTitle}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Final Connected Milestone: Save & Launch Invitations */}
          <div className="relative flex gap-3 sm:gap-5">
            <div className="flex flex-col items-center shrink-0">
              <span
                className={`relative z-10 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full transition ${
                  missing.length === 0
                    ? "bg-emerald-700 text-white shadow-sm ring-4 ring-emerald-100"
                    : "border-2 border-amber-300 bg-amber-50 text-amber-800"
                }`}
              >
                <Sparkles className="h-4 w-4" />
              </span>
            </div>

            <div className="flex-1 min-w-0 rounded-2xl border border-rose-200 bg-rose-50/40 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif text-base font-bold text-stone-900">
                    {missing.length === 0
                      ? "All essentials ready — launch your guest list!"
                      : "Save progress or finish required steps"}
                  </h3>
                  <p className="text-xs text-stone-600">
                    {missing.length === 0
                      ? "Save your celebration setup to start tracking invited vs. remaining guests."
                      : "Fields marked * are needed before inviting contacts. You can save a draft anytime."}
                  </p>
                </div>
              </div>

              {missing.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {missing.map((item) => (
                    <li
                      key={item}
                      className="rounded-full bg-white border border-amber-200 px-2.5 py-1 text-[11px] font-medium text-amber-900"
                    >
                      Still needed: {item}
                    </li>
                  ))}
                </ul>
              )}

              <div className="setup-save-bar flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems}
                  onClick={(e) => {
                    void save(e, false);
                  }}
                  className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                >
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={busy || uploading || musicUploading || libraryLoading || !libraryItems || missing.length > 0}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {uploading || musicUploading
                    ? "Uploading…"
                    : busy
                    ? "Saving…"
                    : "Save details & invite contacts"}
                  {!busy && !uploading && !musicUploading && <ArrowRight className="h-4 w-4" />}
                </button>
                {previewControls}
                {notice && (
                  <p
                    role={error ? "alert" : "status"}
                    className={`text-xs sm:text-sm font-medium ${
                      error ? "text-red-700" : "text-emerald-800"
                    }`}
                  >
                    {notice}
                  </p>
                )}
              </div>
              {hasUnsavedChanges && (
                <p role="status" className="text-xs font-medium text-amber-800">
                  Unsaved invitation changes — preview is up to date, save to apply them.
                </p>
              )}
              {previewModal}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
