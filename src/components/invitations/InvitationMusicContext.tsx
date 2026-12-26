"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { InvitationPlaybackContext } from "./InvitationPlaybackContext";
import {
  invitationMusicSource,
  musicWindow,
  videoMusicPosition,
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

function videoMusicTarget(
  audio: HTMLAudioElement,
  music: InvitationMusic,
  videoTime: number,
): { target: number; within: boolean } {
  const mapped = videoMusicPosition(music, videoTime, knownDuration(audio));
  return { target: mapped.position, within: mapped.within };
}

export interface InvitationMusicControl {
  music: InvitationMusic | null;
  source: { src: string; title: string } | null;
  playing: boolean;
  blocked: boolean;
  failed: boolean;
  play: () => Promise<void>;
  toggle: () => Promise<void>;
  playWithVideo: (videoTime: number) => Promise<void>;
  pauseMusic: () => void;
  videoPlayed: (videoTime: number) => void;
  videoPaused: () => void;
  videoSeeked: (videoTime: number, playing: boolean) => void;
  videoTimeUpdate: (videoTime: number, playing: boolean) => void;
  videoEnded: () => void;
  setVideoRate: (rate: number) => void;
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
  const syncActiveRef = useRef(false);
  const lastVideoTimeRef = useRef<number | null>(null);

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
    syncActiveRef.current = false;
    lastVideoTimeRef.current = null;
    if (!audio) return;
    audio.pause();
    audio.playbackRate = 1;
    setPlaying(false);
    setBlocked(false);
    setFailed(false);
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

  function startSyncPlayback(audio: HTMLAudioElement, target: number) {
    if (audio.ended || Math.abs(audio.currentTime - target) > 0.05) seekWithin(audio, target);
    const attempt = audio.play();
    attempt
      .then(() => {
        setBlocked(false);
        setFailed(false);
      })
      .catch(() => setBlocked(true));
  }

  async function playWithVideo(videoTime: number) {
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    syncActiveRef.current = true;
    lastVideoTimeRef.current = videoTime;
    if (failed) {
      setFailed(false);
      setBlocked(false);
      try {
        audio.load();
      } catch {
        // play() below reports anything still wrong.
      }
    }
    const mapped = videoMusicTarget(audio, music, videoTime);
    if (!mapped.within) {
      audio.pause();
      return;
    }
    if (audio.ended || Math.abs(audio.currentTime - mapped.target) > 0.05) {
      seekWithin(audio, mapped.target);
    }
    try {
      await audio.play();
      setBlocked(false);
      setFailed(false);
    } catch {
      setBlocked(true);
    }
  }

  function pauseMusic() {
    syncActiveRef.current = false;
    audioRef.current?.pause();
  }

  function videoPlayed(videoTime: number) {
    lastVideoTimeRef.current = videoTime;
    if (!syncActiveRef.current) return;
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    const mapped = videoMusicTarget(audio, music, videoTime);
    if (!mapped.within) {
      if (!audio.paused) audio.pause();
      return;
    }
    if (audio.paused) {
      startSyncPlayback(audio, mapped.target);
    } else if (Math.abs(audio.currentTime - mapped.target) > 0.5) {
      seekWithin(audio, mapped.target);
    }
  }

  function videoPaused() {
    if (!syncActiveRef.current) return;
    audioRef.current?.pause();
  }

  function videoSeeked(videoTime: number, playing: boolean) {
    lastVideoTimeRef.current = videoTime;
    if (!syncActiveRef.current) return;
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    const mapped = videoMusicTarget(audio, music, videoTime);
    if (!mapped.within) {
      if (!audio.paused) audio.pause();
      return;
    }
    seekWithin(audio, mapped.target);
    if (playing && audio.paused) startSyncPlayback(audio, mapped.target);
  }

  function videoTimeUpdate(videoTime: number, playing: boolean) {
    lastVideoTimeRef.current = videoTime;
    if (!syncActiveRef.current) return;
    const audio = audioRef.current;
    if (!audio || !music || !src) return;
    const mapped = videoMusicTarget(audio, music, videoTime);
    if (!mapped.within) {
      if (!audio.paused) audio.pause();
      return;
    }
    if (audio.paused) {
      if (playing) startSyncPlayback(audio, mapped.target);
      return;
    }
    if (Math.abs(audio.currentTime - mapped.target) > 0.75) seekWithin(audio, mapped.target);
  }

  function videoEnded() {
    lastVideoTimeRef.current = 0;
    if (!syncActiveRef.current) return;
    audioRef.current?.pause();
  }

  function setVideoRate(rate: number) {
    const audio = audioRef.current;
    if (!audio) return;
    const safe = Number.isFinite(rate) ? Math.min(4, Math.max(0.25, rate)) : 1;
    try {
      audio.playbackRate = safe;
    } catch {
      // Older browsers can reject unusual rates; keep the default rate.
    }
  }

  function handleLoadedMetadata() {
    const audio = audioRef.current;
    if (!audio || !music || !syncActiveRef.current || lastVideoTimeRef.current === null) return;
    const mapped = videoMusicTarget(audio, music, lastVideoTimeRef.current);
    if (!mapped.within) return;
    if (Math.abs(audio.currentTime - mapped.target) > 0.15) seekWithin(audio, mapped.target);
  }

  return (
    <InvitationMusicContext.Provider
      value={{
        music,
        source,
        playing,
        blocked,
        failed,
        play,
        toggle,
        playWithVideo,
        pauseMusic,
        videoPlayed,
        videoPaused,
        videoSeeked,
        videoTimeUpdate,
        videoEnded,
        setVideoRate,
      }}
    >
      {children}
      {music && src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={handleLoadedMetadata}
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
