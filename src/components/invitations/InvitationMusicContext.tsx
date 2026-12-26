"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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

export interface InvitationMusicControl {
  music: InvitationMusic | null;
  source: { src: string; title: string } | null;
  playing: boolean;
  blocked: boolean;
  failed: boolean;
  play: () => Promise<void>;
  toggle: () => Promise<void>;
}

const InvitationMusicContext = createContext<InvitationMusicControl | null>(null);

export function useInvitationMusic() {
  return useContext(InvitationMusicContext);
}

export function InvitationMusicProvider({
  music,
  children,
}: {
  music: InvitationMusic | null;
  children: ReactNode;
}) {
  const opened = useContext(InvitationPlaybackContext);
  const source = invitationMusicSource(music);
  const src = source?.src || "";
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

  async function play() {
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    if (!audio.paused) {
      setPlaying(true);
      setBlocked(false);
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

  async function toggle() {
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    if (playing && !audio.paused) {
      audio.pause();
      return;
    }
    await play();
  }

  return (
    <InvitationMusicContext.Provider value={{ music, source, playing, blocked, failed, play, toggle }}>
      {children}
      {music && src && (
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
      )}
    </InvitationMusicContext.Provider>
  );
}
