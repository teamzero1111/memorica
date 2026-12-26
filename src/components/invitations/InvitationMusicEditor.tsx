"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Music, Pause, Play, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { EventMedia } from "@/lib/event-setup";
import {
  BUILTIN_MUSIC_TRACKS,
  MAX_INVITATION_MUSIC_BYTES,
  MAX_UPLOADED_INVITATION_MUSIC_BYTES,
  MUSIC_FILE_ACCEPT,
  MUSIC_UPLOAD_MIME,
  builtinMusicTrack,
  formatMusicTime,
  invitationMusicSource,
  isInvitationMusicFile,
  musicWindow,
  type BuiltinMusicTrack,
  type InvitationMusic,
} from "@/lib/invitation-music";
import { encodeUserHintHeader } from "@/lib/types";

function readAudioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      finish(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}

export default function InvitationMusicEditor({
  weddingId,
  music,
  onChange,
  disabled = false,
  onUploadingChange,
  variant = "panel",
}: {
  weddingId: string;
  music: InvitationMusic | null;
  onChange: (music: InvitationMusic | null) => void;
  disabled?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  variant?: "panel" | "inline";
}) {
  const { user } = useAuth();
  const [choosing, setChoosing] = useState(() => !music);
  const [tab, setTab] = useState<"library" | "upload">("library");
  const [clipPlaying, setClipPlaying] = useState(false);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [uploading, setUploading] = useState(false);
  const [uploadLabel, setUploadLabel] = useState("");
  const [error, setError] = useState("");
  const clipAudio = useRef<HTMLAudioElement>(null);
  const clipBoundary = useRef<() => void>(() => {});
  const inline = variant === "inline";

  const locked = disabled || uploading;
  const selected = invitationMusicSource(music);
  const selectedSrc = selected?.src || "";
  const selectedDuration = selectedSrc
    ? durations[selectedSrc] ??
      (music?.source === "library" ? builtinMusicTrack(music.trackId)?.durationSeconds : undefined)
    : undefined;
  const hasKnownDuration =
    typeof selectedDuration === "number" && Number.isFinite(selectedDuration) && selectedDuration > 0;
  const bounds = music ? musicWindow(music, hasKnownDuration ? selectedDuration : null) : null;
  const wholeSeconds = hasKnownDuration ? Math.max(1, Math.floor(selectedDuration as number)) : 0;

  useEffect(() => {
    if (!music) setChoosing(true);
  }, [music]);

  useEffect(() => {
    const audio = clipAudio.current;
    audio?.pause();
    setClipPlaying(false);
  }, [
    choosing,
    music?.source,
    music?.trackId,
    music?.asset?.id,
    music?.startSeconds,
    music?.clipSeconds,
    music?.loop,
  ]);

  useEffect(() => {
    if (!hasKnownDuration || !music || uploading) return;
    const clipSeconds = Math.max(1, Math.min(music.clipSeconds, wholeSeconds));
    const startSeconds = Math.min(music.startSeconds, Math.max(0, wholeSeconds - clipSeconds));
    if (clipSeconds !== music.clipSeconds || startSeconds !== music.startSeconds) {
      onChange({ ...music, startSeconds, clipSeconds });
    }
  }, [hasKnownDuration, music, onChange, uploading, wholeSeconds]);

  useEffect(() => {
    if (!clipPlaying) return;
    let frame = 0;
    const tick = () => {
      clipBoundary.current();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clipPlaying]);

  useEffect(
    () => () => {
      clipAudio.current?.pause();
    },
    [],
  );

  function audioDuration(audio: HTMLAudioElement): number | null {
    return Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : hasKnownDuration
      ? (selectedDuration as number)
      : null;
  }

  function handleClipBoundary() {
    const audio = clipAudio.current;
    if (!audio || !music || audio.ended) return;
    const { start, end } = musicWindow(music, audioDuration(audio));
    if (audio.currentTime < end - 0.02) return;
    if (music.loop) {
      try {
        audio.currentTime = start;
      } catch {
        // Seeking becomes safe once metadata is available.
      }
    } else {
      audio.pause();
      setClipPlaying(false);
    }
  }
  clipBoundary.current = handleClipBoundary;

  function handleClipEnded() {
    const audio = clipAudio.current;
    if (!audio || !music) return;
    if (!music.loop) {
      setClipPlaying(false);
      return;
    }
    const { start } = musicWindow(music, audioDuration(audio));
    try {
      audio.currentTime = start;
    } catch {
      // Playback below reports any remaining issue.
    }
    const attempt = audio.play();
    if (attempt) {
      attempt
        .then(() => setClipPlaying(true))
        .catch(() => setClipPlaying(false));
    }
  }

  async function toggleClip() {
    const audio = clipAudio.current;
    if (!audio || !music) return;
    setError("");
    if (clipPlaying && !audio.paused) {
      audio.pause();
      return;
    }
    const { start, end } = musicWindow(music, audioDuration(audio));
    if (audio.ended || audio.currentTime < start - 0.05 || audio.currentTime >= end - 0.05) {
      try {
        audio.currentTime = start;
      } catch {
        // Ignore seek failures; play still reports real errors.
      }
    }
    try {
      await audio.play();
      setClipPlaying(true);
    } catch {
      setClipPlaying(false);
      setError("Your browser could not preview this music. Tap preview again.");
    }
  }

  function chooseTrack(track: BuiltinMusicTrack) {
    if (locked) return;
    const duration = durations[track.file] ?? track.durationSeconds;
    const whole = Math.max(1, Math.floor(duration));
    onChange({
      source: "library",
      trackId: track.id,
      asset: null,
      startSeconds: 0,
      clipSeconds: Math.max(1, Math.min(30, whole)),
      loop: true,
    });
    setChoosing(false);
    setError("");
  }

  async function uploadMusic(file: File) {
    if (locked) return;
    setError("");
    if (!isInvitationMusicFile(file)) {
      setError("Choose an MP3 file. Other audio formats are not supported.");
      return;
    }
    if (file.size === 0) {
      setError("The selected file is empty. Please choose another MP3.");
      return;
    }
    if (file.size > MAX_UPLOADED_INVITATION_MUSIC_BYTES) {
      setError("MP3 files must be 20 MB or smaller.");
      return;
    }
    setUploading(true);
    onUploadingChange?.(true);
    setUploadLabel("Checking MP3…");
    try {
      const duration = await readAudioDuration(file);
      if (!duration || duration < 1) {
        throw new Error("This file could not be read as an MP3. Choose a different MP3 file.");
      }
      let asset: EventMedia;
      if (file.size <= MAX_INVITATION_MUSIC_BYTES) {
        setUploadLabel("Uploading MP3…");
        const form = new FormData();
        form.append("file", file);
        const response = await fetch(`/api/weddings/${weddingId}/media?scope=music`, {
          method: "POST",
          credentials: "same-origin",
          headers: { ...encodeUserHintHeader(user) },
          body: form,
        });
        const data = (await response.json().catch(() => ({}))) as { asset?: EventMedia; error?: string };
        if (!response.ok || !data.asset) {
          if (response.status === 413) {
            throw new Error("This MP3 is too large for this upload. Try a smaller file.");
          }
          throw new Error(data.error || `Upload failed (HTTP ${response.status}). Please try again.`);
        }
        asset = data.asset;
      } else {
        const endpoint = `/api/weddings/${weddingId}/invitation-music`;
        const headers = { "Content-Type": "application/json" };
        const authorization = await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          headers,
          body: JSON.stringify({ mime: MUSIC_UPLOAD_MIME, size: file.size }),
        });
        const credentials = (await authorization.json().catch(() => null)) as {
          id?: string;
          pathname?: string;
          clientToken?: string;
          error?: string;
        } | null;
        if (!authorization.ok || !credentials?.clientToken || !credentials?.pathname) {
          throw new Error(credentials?.error || "Could not start the MP3 upload.");
        }
        setUploadLabel("Uploading MP3… 0%");
        const { put } = await import("@vercel/blob/client");
        await put(credentials.pathname, file, {
          access: "private",
          token: credentials.clientToken,
          contentType: MUSIC_UPLOAD_MIME,
          onUploadProgress: ({ percentage }) => {
            setUploadLabel(
              percentage < 100
                ? `Uploading MP3… ${Math.floor(percentage)}%`
                : "Verifying MP3…",
            );
          },
        });
        const response = await fetch(endpoint, {
          method: "PUT",
          credentials: "same-origin",
          headers,
          body: JSON.stringify({
            id: credentials.id,
            mime: MUSIC_UPLOAD_MIME,
            name: file.name.slice(0, 255),
          }),
        });
        const result = (await response.json().catch(() => null)) as {
          asset?: EventMedia;
          error?: string;
        } | null;
        if (!response.ok || !result?.asset) {
          throw new Error(result?.error || "Could not add the uploaded MP3 to the invitation.");
        }
        asset = result.asset;
      }
      const src = `/api/media/${asset.id}`;
      setDurations((previous) => ({ ...previous, [src]: duration }));
      onChange({
        source: "upload",
        trackId: null,
        asset,
        startSeconds: 0,
        clipSeconds: Math.max(1, Math.min(30, Math.floor(duration))),
        loop: true,
      });
      setChoosing(false);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload this MP3. Try again.");
    } finally {
      setUploading(false);
      setUploadLabel("");
      onUploadingChange?.(false);
    }
  }

  function updateStart(value: number) {
    if (!music || !hasKnownDuration) return;
    const clipSeconds = Math.max(1, Math.min(music.clipSeconds, wholeSeconds));
    const startSeconds = Math.max(0, Math.min(Math.round(value), Math.max(0, wholeSeconds - clipSeconds)));
    if (startSeconds !== music.startSeconds || clipSeconds !== music.clipSeconds) {
      onChange({ ...music, startSeconds, clipSeconds });
    }
    setClipPlaying(false);
  }

  function updateClip(value: number) {
    if (!music || !hasKnownDuration) return;
    const clipSeconds = Math.max(1, Math.min(Math.round(value), wholeSeconds));
    const startSeconds = Math.min(music.startSeconds, Math.max(0, wholeSeconds - clipSeconds));
    if (clipSeconds !== music.clipSeconds || startSeconds !== music.startSeconds) {
      onChange({ ...music, startSeconds, clipSeconds });
    }
    setClipPlaying(false);
  }

  function openChooser(source: "library" | "upload") {
    setTab(source);
    setChoosing(true);
    setError("");
  }

  const startMax = music && hasKnownDuration
    ? Math.max(0, wholeSeconds - Math.max(1, Math.min(music.clipSeconds, wholeSeconds)))
    : 0;
  const startValue = music ? Math.min(music.startSeconds, startMax) : 0;
  const clipValue = music && hasKnownDuration
    ? Math.max(1, Math.min(music.clipSeconds, wholeSeconds))
    : 1;

  return (
    <section
      aria-label="Background music"
      className={
        inline
          ? "space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5"
          : "space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 sm:p-5"
      }
    >
      {inline ? (
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-white">
            <Music size={14} />
          </span>
          <p className="text-xs font-semibold text-emerald-950">
            Background music{" "}
            <span className="font-normal text-stone-500">· optional, plays while guests view the invitation</span>
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-white">
            <Music size={17} />
          </span>
          <div className="min-w-0">
            <h3 className="font-serif text-xl text-emerald-950">Background music</h3>
            <p className="text-xs text-stone-600">
              Optional · Pick a song or upload an MP3, then choose which section guests hear.
            </p>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </p>
      )}

      {music && selected && bounds && (
        <div className="space-y-4 rounded-2xl border border-emerald-300 bg-white p-3.5 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-sm font-semibold text-emerald-950">{selected.title}</p>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                  {music.source === "library" ? "Song library" : "Uploaded MP3"}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-600">
                {hasKnownDuration
                  ? `Plays ${formatMusicTime(bounds.start)} to ${formatMusicTime(bounds.end)} · ${formatMusicTime(bounds.end - bounds.start)} selected${music.loop ? " · loops for the whole invitation" : " · plays once"}`
                  : "Reading MP3 length…"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={locked}
                onClick={() => void toggleClip()}
                aria-label={clipPlaying ? `Pause ${selected.title} preview` : `Preview ${selected.title}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-3.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"
              >
                {clipPlaying ? <Pause size={15} /> : <Play size={15} />}
                {clipPlaying ? "Pause preview" : "Preview section"}
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => openChooser(music.source)}
                className="min-h-11 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Change
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  onChange(null);
                  setChoosing(true);
                  setError("");
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 size={14} />
                Remove
              </button>
            </div>
          </div>

          {hasKnownDuration ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-emerald-950">
                  <label htmlFor={`music-start-${weddingId}`}>Start at {formatMusicTime(music.startSeconds)}</label>
                  <span className="text-[11px] font-medium text-emerald-800/80">
                    {formatMusicTime(0)}–{formatMusicTime(wholeSeconds)} full track
                  </span>
                </div>
                <input
                  id={`music-start-${weddingId}`}
                  type="range"
                  min={0}
                  max={startMax}
                  step={1}
                  value={startValue}
                  disabled={locked || startMax < 1}
                  onChange={(event) => updateStart(Number(event.target.value))}
                  aria-valuetext={`Start at ${formatMusicTime(startValue)}`}
                  className="mt-2 h-11 w-full accent-emerald-700 disabled:opacity-50"
                />
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-emerald-950">
                  <label htmlFor={`music-length-${weddingId}`}>
                    Play for {formatMusicTime(music.clipSeconds)}
                  </label>
                  <span className="text-[11px] font-medium text-emerald-800/80">
                    ends at {formatMusicTime(bounds.end)}
                  </span>
                </div>
                <input
                  id={`music-length-${weddingId}`}
                  type="range"
                  min={1}
                  max={wholeSeconds}
                  step={1}
                  value={clipValue}
                  disabled={locked}
                  onChange={(event) => updateClip(Number(event.target.value))}
                  aria-valuetext={`Play ${formatMusicTime(clipValue)}`}
                  className="mt-2 h-11 w-full accent-emerald-700 disabled:opacity-50"
                />
              </div>
              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-100 bg-white px-3 py-2.5 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={music.loop}
                  disabled={locked}
                  onChange={(event) => {
                    onChange({ ...music, loop: event.target.checked });
                    setClipPlaying(false);
                  }}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
                />
                <span>
                  <strong className="block font-semibold text-emerald-950">Loop this section for the whole invitation</strong>
                  <span className="block pt-0.5 text-stone-600">
                    {music.loop
                      ? "Repeats the chosen section continuously while guests browse."
                      : "Plays the chosen section once when the invitation opens, then stops."}
                  </span>
                </span>
              </label>
              {music.source === "upload" && (
                <p className="text-[11px] text-stone-500">
                  Guests hear only this selected section — the rest of your MP3 stays hidden.
                </p>
              )}
            </div>
          ) : (
            <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
              Reading the MP3 length so you can choose the section…
            </p>
          )}
        </div>
      )}

      {(!music || choosing) && (
        <div className="space-y-3">
          {music && (
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-stone-700">
                {tab === "library" ? "Choose a song from the library" : "Upload your own MP3"}
              </p>
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  setChoosing(false);
                  setError("");
                }}
                className="min-h-11 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          )}
          <div role="tablist" aria-label="Background music source" className="grid grid-cols-2 gap-2">
            <button
              type="button"
              role="tab"
              id={`music-tab-library-${weddingId}`}
              aria-selected={tab === "library"}
              aria-controls={`music-panel-${weddingId}`}
              disabled={locked}
              onClick={() => {
                setTab("library");
                setError("");
              }}
              className={`min-h-11 rounded-xl border px-3 text-xs font-semibold transition disabled:opacity-50 ${
                tab === "library"
                  ? "border-emerald-700 bg-emerald-800 text-white"
                  : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300"
              }`}
            >
              Choose a song
            </button>
            <button
              type="button"
              role="tab"
              id={`music-tab-upload-${weddingId}`}
              aria-selected={tab === "upload"}
              aria-controls={`music-panel-${weddingId}`}
              disabled={locked}
              onClick={() => {
                setTab("upload");
                setError("");
              }}
              className={`min-h-11 rounded-xl border px-3 text-xs font-semibold transition disabled:opacity-50 ${
                tab === "upload"
                  ? "border-emerald-700 bg-emerald-800 text-white"
                  : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300"
              }`}
            >
              Upload MP3
            </button>
          </div>

          <div
            role="tabpanel"
            id={`music-panel-${weddingId}`}
            aria-labelledby={`music-tab-${tab}-${weddingId}`}
            className="space-y-3"
          >
            {tab === "library" ? (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-stone-700">
                  Song
                  <select
                    aria-label="Choose a background song"
                    value={music?.source === "library" ? music.trackId || "" : ""}
                    disabled={locked}
                    onChange={(event) => {
                      const track = builtinMusicTrack(event.target.value);
                      if (track) chooseTrack(track);
                    }}
                    className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base sm:text-sm disabled:opacity-60"
                  >
                    <option value="" disabled>Choose a song from the library…</option>
                    {BUILTIN_MUSIC_TRACKS.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.title} · {track.mood} · {formatMusicTime(track.durationSeconds)}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-[11px] text-stone-500">
                  {BUILTIN_MUSIC_TRACKS.length} songs in the library. Pick one to preview and choose the
                  section guests hear, or switch to Upload MP3 for your own song.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <label
                  className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-emerald-300 bg-white p-4 text-sm font-semibold text-emerald-900 ${
                    locked ? "cursor-not-allowed opacity-60" : "hover:bg-emerald-50/50"
                  }`}
                >
                  {uploading ? (
                    <Loader2 size={20} className="shrink-0 animate-spin" />
                  ) : (
                    <Upload size={20} className="shrink-0" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate">
                      {uploading ? uploadLabel || "Uploading MP3…" : "Choose an MP3 file"}
                    </span>
                    <small className="mt-0.5 block font-normal text-stone-500">
                      MP3 only · up to 20 MB
                    </small>
                  </span>
                  <input
                    type="file"
                    accept={MUSIC_FILE_ACCEPT}
                    disabled={locked}
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0] || null;
                      event.target.value = "";
                      if (file) void uploadMusic(file);
                    }}
                  />
                </label>
                <p className="text-[11px] leading-relaxed text-stone-500">
                  MP3 files over 4 MB upload privately straight from your device. After uploading, choose
                  the section that plays and whether it loops.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {music && selected && (
        <audio
          ref={clipAudio}
          src={selectedSrc}
          preload="metadata"
          onLoadedMetadata={(event) => {
            const audio = event.currentTarget;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setDurations((previous) =>
                previous[selectedSrc] === audio.duration
                  ? previous
                  : { ...previous, [selectedSrc]: audio.duration },
              );
            }
          }}
          onPlay={() => setClipPlaying(true)}
          onPause={() => setClipPlaying(false)}
          onEnded={handleClipEnded}
          onError={() => {
            setClipPlaying(false);
            setError("This audio could not be played. Check that the file is a valid MP3.");
          }}
        />
      )}

    </section>
  );
}
