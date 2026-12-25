"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { Music, Pause, Play } from "lucide-react";
import { InvitationPlaybackContext } from "./InvitationPlaybackContext";
import {
  invitationMusicSource,
  musicWindow,
  type InvitationMusic,
} from "@/lib/invitation-music";

function knownDuration(audio: HTMLAudioElement): number | null {
  return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
}

function seekWithin(audio: HTMLAudioElement, seconds: number) {
  try {
    audio.currentTime = Math.max(0, seconds);
  } catch {
    // Some browsers reject seeking until metadata is ready.
  }
}

export default function InvitationMusicPlayer({ music }: { music: InvitationMusic | null }) {
  const opened = useContext(InvitationPlaybackContext);
  const source = invitationMusicSource(music);
  const src = source?.src || "";
  const title = source?.title || "Background music";
  const startSeconds = music?.startSeconds ?? 0;
  const clipSeconds = music?.clipSeconds ?? 0;
  const loop = music?.loop ?? false;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const boundaryRef = useRef<() => void>(() => {});

  function handleBoundary() {
    const audio = audioRef.current;
    if (!audio || !music || audio.ended) return;
    const { start, end } = musicWindow(music, knownDuration(audio));
    if (audio.currentTime < end - 0.02) return;
    if (music.loop) {
      seekWithin(audio, start);
    } else {
      audio.pause();
      setPlaying(false);
    }
  }
  boundaryRef.current = handleBoundary;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setPlaying(false);
    setBlocked(false);
    setFailed(false);
    if (!opened || !src) return;

    let cancelled = false;
    const begin = () => {
      if (cancelled) return;
      const config = { startSeconds, clipSeconds };
      seekWithin(audio, musicWindow(config, knownDuration(audio)).start);
      const attempt = audio.play();
      if (attempt) {
        attempt
          .then(() => {
            if (!cancelled) {
              setPlaying(true);
              setBlocked(false);
            }
          })
          .catch(() => {
            if (!cancelled) {
              setPlaying(false);
              setBlocked(true);
            }
          });
      }
    };
    const fail = () => {
      if (cancelled) return;
      setPlaying(false);
      setBlocked(false);
      setFailed(true);
    };

    if (audio.readyState >= 1) {
      begin();
    } else {
      audio.addEventListener("loadedmetadata", begin, { once: true });
      audio.addEventListener("error", fail, { once: true });
      try {
        audio.load();
      } catch {
        // The error listener surfaces load failures.
      }
      return () => {
        cancelled = true;
        audio.removeEventListener("loadedmetadata", begin);
        audio.removeEventListener("error", fail);
        audio.pause();
      };
    }
    return () => {
      cancelled = true;
      audio.pause();
    };
  }, [opened, src, startSeconds, clipSeconds, loop]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      boundaryRef.current();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function restartWindow() {
    const audio = audioRef.current;
    if (!audio || !music) return;
    seekWithin(audio, musicWindow(music, knownDuration(audio)).start);
    const attempt = audio.play();
    if (attempt) {
      attempt
        .then(() => {
          setPlaying(true);
          setBlocked(false);
        })
        .catch(() => {
          setPlaying(false);
          setBlocked(true);
        });
    }
  }

  function handleEnded() {
    if (!music) return;
    if (music.loop) restartWindow();
    else setPlaying(false);
  }

  async function toggle() {
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    if (playing && !audio.paused) {
      audio.pause();
      return;
    }
    if (failed) {
      setFailed(false);
      setBlocked(false);
      try {
        audio.load();
      } catch {
        // play() below reports anything still wrong.
      }
    }
    const { start, end } = musicWindow(music, knownDuration(audio));
    if (audio.ended || audio.currentTime < start - 0.05 || audio.currentTime >= end - 0.05) {
      seekWithin(audio, start);
    }
    try {
      await audio.play();
      setBlocked(false);
      setFailed(false);
    } catch {
      setBlocked(true);
    }
  }

  if (!music || !src) return null;

  return (
    <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 print:hidden">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        playsInline
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={handleBoundary}
        onEnded={handleEnded}
        onError={() => {
          setPlaying(false);
          setFailed(true);
        }}
      />
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={
          failed
            ? `Background music unavailable: ${title}`
            : playing
            ? `Pause background music: ${title}`
            : `Play background music: ${title}`
        }
        className="inline-flex min-h-12 max-w-[min(19rem,calc(100vw-2rem))] items-center gap-2.5 rounded-full border border-emerald-200 bg-white/95 py-1.5 pl-1.5 pr-4 text-left text-emerald-950 shadow-lg shadow-emerald-950/10 backdrop-blur transition hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-800 text-white">
          {failed ? (
            <Music size={16} />
          ) : playing ? (
            <Pause size={16} />
          ) : (
            <Play size={16} className="translate-x-[1px]" />
          )}
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-xs font-semibold">{failed ? "Music unavailable" : title}</span>
          <span className="block truncate text-[10px] text-emerald-800/80">
            {failed
              ? "Tap to try again"
              : playing
              ? "Now playing · Tap to pause"
              : blocked
              ? "Tap to play music"
              : "Background music · Tap to play"}
          </span>
        </span>
      </button>
    </div>
  );
}
