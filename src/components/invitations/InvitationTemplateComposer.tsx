"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { formatSubEventTime, type EventSetup } from "@/lib/event-setup";
import { formatWeddingDateRange, type WeddingDTO } from "@/lib/types";
import { prepareInvitationPhoto } from "@/lib/prepare-invitation-photo";
import {
  buildFloralWeddingScenes, FAMILY_FIELDS, FLORAL_WEDDING, invitationCeremonies,
  invitationTemplateLink, type InvitationParents,
} from "@/lib/invitation-templates/catalog";
import { drawFloralWeddingScene, drawInvitationTimeline, loadFloralWeddingArtwork, renderInvitationVideo } from "@/lib/invitation-templates/render";

type Preview = {
  id: string;
  target: string;
  scenes: ReturnType<typeof buildFloralWeddingScenes>;
  artwork: Awaited<ReturnType<typeof loadFloralWeddingArtwork>>;
};

const steps = ["Couple photo", "Parents’ names", "Birthplaces", "Wedding details"] as const;
const input = "mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base";
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-800 disabled:opacity-50";
const primary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50";

export default function InvitationTemplateComposer({
  wedding,
  setup,
  disabled,
  onAdd,
  onRenderingChange,
  onClose,
}: {
  wedding: WeddingDTO;
  setup: EventSetup;
  disabled: boolean;
  onAdd: (file: File, id: string, target: string, signal: AbortSignal) => Promise<void>;
  onRenderingChange: (rendering: boolean) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [target, setTarget] = useState("overall");
  const [parents, setParents] = useState<InvitationParents>(() => ({
    partnerOneMother: setup.partnerOneMother,
    partnerOneFather: setup.partnerOneFather,
    partnerTwoMother: setup.partnerTwoMother,
    partnerTwoFather: setup.partnerTwoFather,
  }));
  const [includeParents, setIncludeParents] = useState(true);
  const [birthplaces, setBirthplaces] = useState({ groomBirthplace: "", brideBirthplace: "" });
  const [includeBirthplaces, setIncludeBirthplaces] = useState(true);
  const [venueAddress, setVenueAddress] = useState("");
  const [photoId, setPhotoId] = useState(setup.photos[0]?.id ?? "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [slide, setSlide] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const operation = useRef<AbortController | null>(null);
  const renderedFile = useRef<File | null>(null);
  const photos = setup.photos.filter((item) => item.mime.startsWith("image/"));
  const busy = disabled || preparing || progress !== null;
  const savedPhoto = photos.find((item) => item.id === photoId);
  const ceremonies = invitationCeremonies(setup, target);

  function moveToStep(next: number) {
    setStep(next);
    setError("");
  }

  useEffect(() => () => {
    if (operation.current) {
      operation.current.abort();
      onRenderingChange(false);
    }
  }, [onRenderingChange]);
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context || !preview) return;
    if (!playing) {
      drawFloralWeddingScene(context, preview.scenes[slide], preview.artwork);
      return;
    }
    const started = performance.now();
    const length = preview.scenes.reduce((sum, scene) => sum + scene.seconds, 0);
    let frameId = 0;
    function frame(now: number) {
      if (!context || !preview) return;
      const time = (now - started) / 1000;
      if (time >= length) {
        setSlide(preview.scenes.length - 1);
        setPlaying(false);
        return;
      }
      drawInvitationTimeline(context, preview.scenes, preview.artwork, time);
      frameId = requestAnimationFrame(frame);
    }
    frameId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(frameId);
  }, [preview, slide, playing]);

  async function preparePreview() {
    if (busy) return;
    setPreparing(true);
    setError("");
    let objectUrl: string | undefined;
    try {
      const scenes = buildFloralWeddingScenes(wedding, setup, target, {
        parents: includeParents ? parents : null,
        ...(includeBirthplaces ? birthplaces : {}),
        venueAddress,
      });
      if (!photo && !savedPhoto) throw new Error("Choose or upload one couple photo.");
      if (photo) objectUrl = URL.createObjectURL(await prepareInvitationPhoto(photo));
      const photoUrl = objectUrl ?? `/api/media/${savedPhoto?.id}`;
      const id = crypto.randomUUID();
      const artwork = await loadFloralWeddingArtwork(photoUrl, invitationTemplateLink(window.location.origin, wedding.slug, id));
      setSlide(0);
      renderedFile.current = null;
      setPreview({ id, target, scenes, artwork });
    } catch (error) {
      setError(error instanceof Error ? error.message : "The preview could not be prepared.");
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setPreparing(false);
    }
  }

  async function addToLibrary() {
    if (!preview || busy) return;
    const controller = new AbortController();
    operation.current = controller;
    setPlaying(false);
    setProgress(0);
    setError("");
    onRenderingChange(true);
    try {
      renderedFile.current ??= await renderInvitationVideo(preview.scenes, preview.artwork, controller.signal, setProgress);
      controller.signal.throwIfAborted();
      setProgress(100);
      await onAdd(renderedFile.current, preview.id, preview.target, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "The invitation could not be added.");
      }
    } finally {
      operation.current = null;
      setProgress(null);
      onRenderingChange(false);
    }
  }

  return (
    <section
      aria-label="Invitation template"
      className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "text") {
          event.preventDefault();
        }
      }}
    >
      <div>
        <h4 className="font-serif text-xl font-semibold text-emerald-950">{FLORAL_WEDDING.title}</h4>
        <p className="mt-1 text-sm text-stone-600">One couple photo is enough. Add optional details to make your invitation more personal.</p>
      </div>
      {!preview ? (
        <>
          <div className="border-t border-emerald-200 pt-4" aria-live="polite">
            <p className="text-xs font-semibold text-emerald-800">Step {step + 1} of {steps.length}</p>
            <h5 className="mt-1 text-lg font-semibold text-emerald-950">{steps[step]}</h5>
          </div>
          {step === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-600">Start with one photo of the two of you. A clear photo with both faces near the centre works well in the portrait frame.</p>
              {photos.length > 0 && (
                <label className="block text-sm font-semibold">
                  Choose a couple photo
                  <select value={savedPhoto?.id ?? ""} onChange={(event) => { setPhotoId(event.target.value); setPhoto(null); }} disabled={busy} className={input}>
                    <option value="">Upload a new photo</option>
                    {photos.map((item, index) => <option key={item.id} value={item.id}>{`Photo ${index + 1} · ${item.name}`}</option>)}
                  </select>
                </label>
              )}
              {!savedPhoto && (
                <label className="block text-sm font-semibold">
                  Upload one couple photo
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} className="mt-1 block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-xl file:border file:border-stone-300 file:bg-white file:px-3" />
                  {photo && <span className="block truncate pt-1 text-xs font-normal text-stone-600">Selected photo · {photo.name}</span>}
                </label>
              )}
            </div>
          )}
          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-600">Add parents’ names for a slide that introduces your families. We’ve filled in any names already saved. You can include just one name or skip this step.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {FAMILY_FIELDS.map(([key, label]) => (
                  <label className="block text-sm font-semibold" key={key}>
                    {label}
                    <input className={input} value={parents[key] ?? ""} maxLength={500} disabled={busy} onChange={(event) => setParents({ ...parents, [key]: event.target.value })} />
                  </label>
                ))}
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-600">Sharing where you were born adds a personal slide about the two of you. A city or town is enough.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {([["groomBirthplace", "Groom’s birthplace"], ["brideBirthplace", "Bride’s birthplace"]] as const).map(([key, label]) => (
                  <label className="block text-sm font-semibold" key={key}>
                    {label}
                    <input className={input} value={birthplaces[key]} maxLength={120} disabled={busy} onChange={(event) => setBirthplaces({ ...birthplaces, [key]: event.target.value })} />
                  </label>
                ))}
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="space-y-3">
              <p className="text-sm text-stone-600">Review the details guests will see. A full street address makes the venue easier to find.</p>
              <label className="block text-sm font-semibold">
                Which part of the wedding?
                <select value={target} onChange={(event) => setTarget(event.target.value)} disabled={busy} className={input}>
                  <option value="overall">Full wedding</option>
                  {setup.subEvents.filter((item) => item.name.trim()).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <dl className="grid gap-3 rounded-xl border border-emerald-100 bg-white p-3 text-sm sm:grid-cols-2">
                <div><dt className="font-semibold">Couple</dt><dd className="break-words">{[setup.groomName, setup.brideName].filter(Boolean).join(" & ") || "Add names in Event Setup"}</dd></div>
                <div><dt className="font-semibold">Saved venue</dt><dd className="break-words">{wedding.venue || "Add a venue in Event Setup"}</dd></div>
                {target === "overall" && <div><dt className="font-semibold">Wedding dates</dt><dd>{formatWeddingDateRange(wedding.date, wedding.endDate) || "Add dates in Event Setup"}</dd></div>}
                {ceremonies.length > 0 && <div><dt className="font-semibold">Ceremonies</dt><dd><ul>{ceremonies.map((item) => (
                  <li className="break-words" key={item.id}>{[item.name, formatSubEventTime(item.from)].filter(Boolean).join(" · ")}</li>
                ))}</ul></dd></div>}
              </dl>
              <label className="block text-sm font-semibold">
                Full venue address <span className="font-normal text-stone-600">(optional)</span>
                <textarea className={`${input} py-2`} rows={2} value={venueAddress} maxLength={240} disabled={busy} onChange={(event) => setVenueAddress(event.target.value)} aria-describedby="floral-address-help" />
                <span id="floral-address-help" className="mt-1 block text-xs font-normal text-stone-600">Include street, locality, city and postcode if needed. Leave this blank if the saved venue is enough.</span>
              </label>
              <p className="text-xs text-stone-600">Edits here apply to this invitation. To update your saved wedding details, use Event Setup.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {step === 0 && <button type="button" className={primary} disabled={busy || (!photo && !savedPhoto)} onClick={() => moveToStep(1)}>Continue</button>}
            {step === 1 && <>
              <button type="button" className={primary} disabled={busy} onClick={() => { setIncludeParents(true); moveToStep(2); }}>Continue</button>
              <button type="button" className={action} disabled={busy} onClick={() => { setIncludeParents(false); moveToStep(2); }}>Skip family slide</button>
            </>}
            {step === 2 && <>
              <button type="button" className={primary} disabled={busy} onClick={() => { setIncludeBirthplaces(true); moveToStep(3); }}>Continue</button>
              <button type="button" className={action} disabled={busy} onClick={() => { setIncludeBirthplaces(false); moveToStep(3); }}>Skip birthplace slide</button>
            </>}
            {step === 3 && <button type="button" className={primary} disabled={busy} onClick={() => void preparePreview()}>{preparing ? "Preparing preview…" : "Preview this design"}</button>}
            <button type="button" className={action} disabled={busy} onClick={() => step > 0 ? moveToStep(step - 1) : onClose()}>{step > 0 ? "Back" : "Cancel"}</button>
          </div>
        </>
      ) : (
        <>
          <div className="mx-auto w-full max-w-[270px] overflow-hidden rounded-2xl border border-amber-200 shadow-sm">
            <canvas ref={canvasRef} width={540} height={960} className="block h-auto w-full bg-amber-50" aria-label={`Invitation preview, ${preview.scenes[slide].heading}`} />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" className={action} aria-label="Previous scene" disabled={busy || playing || slide === 0} onClick={() => setSlide(slide - 1)}><ChevronLeft size={18} /></button>
            <button type="button" className={action} disabled={busy} onClick={() => setPlaying(!playing)}>{!playing && <Play size={16} />}{playing ? "Stop preview" : "Play preview"}</button>
            <button type="button" className={action} aria-label="Next scene" disabled={busy || playing || slide === preview.scenes.length - 1} onClick={() => setSlide(slide + 1)}><ChevronRight size={18} /></button>
          </div>
          {!playing && (
            <p className="text-center text-sm text-stone-600" aria-live="polite">
              {slide + 1} of {preview.scenes.length} · {preview.scenes[slide].heading}
            </p>
          )}
          {progress !== null && (
            <div className="space-y-1">
              <p role="status" className="text-sm text-emerald-950">{progress < 100 ? "Generating your video. Keep this tab in view." : "Adding the video to your invitation library…"}</p>
              <progress aria-label="Invitation generation progress" value={progress} max={100} className="w-full accent-emerald-800" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={busy} onClick={() => void addToLibrary()}>{error && renderedFile.current ? "Retry adding invitation" : "Generate and add to library"}</button>
            <button type="button" className={action} disabled={busy} onClick={() => { setPlaying(false); setPreview(null); setError(""); }}>Edit invitation details</button>
            {progress !== null && progress < 100 ? (
              <button type="button" className={action} onClick={() => operation.current?.abort()}>Cancel generation</button>
            ) : (
              <button type="button" className={action} disabled={busy} onClick={onClose}>Cancel</button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{error}</p>}
    </section>
  );
}
