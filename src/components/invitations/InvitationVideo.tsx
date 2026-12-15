"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { Play, Volume2 } from "lucide-react";
import type { EventMedia } from "@/lib/event-setup";
import { InvitationPlaybackContext } from "./InvitationPlaybackContext";

export default function InvitationVideo({ asset, autoPlay = false }: { asset: EventMedia; autoPlay?: boolean }) {
  const opened = useContext(InvitationPlaybackContext);
  const video = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(autoPlay);
  const [blocked, setBlocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = `/api/media/${asset.id}`;

  useEffect(() => {
    setFailed(false);
    setBlocked(false);
    setMuted(autoPlay);
  }, [asset.id, autoPlay]);

  useEffect(() => {
    const player = video.current;
    if (!player || !autoPlay) return;
    if (!opened) { player.pause(); return; }
    // Muted inline playback is the compatible phone default. Never retry in a
    // loop or hide browser blocking; the guest always has a real Play button.
    let active = true;
    player.muted = true;
    setMuted(true);
    player.play().catch(() => { if (active) setBlocked(true); });
    return () => { active = false; player.pause(); };
  }, [asset.id, autoPlay, opened]);

  async function playWithSound() {
    const player = video.current;
    if (!player) return;
    player.muted = false;
    setMuted(false);
    try { await player.play(); setBlocked(false); }
    catch { setBlocked(true); }
  }

  return <figure className="space-y-2">
    <video key={asset.id} ref={video} src={url} controls playsInline muted={muted}
      preload={autoPlay && !opened ? "none" : "metadata"}
      autoPlay={autoPlay && opened}
      onPlay={() => setBlocked(false)} onError={() => setFailed(true)}
      onVolumeChange={() => setMuted(Boolean(video.current?.muted))}
      aria-label={`Invitation video: ${asset.name}`}
      className="max-h-[65dvh] w-full rounded-xl bg-stone-950 object-contain">
      Your browser cannot play this invitation video. <a href={url}>Open the video</a>.
    </video>
    {failed ? <figcaption role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      This video could not be played. Try opening it below. Hosts: export as MP4 with H.264 video and AAC audio for the widest phone support.
      <a href={url} target="_blank" rel="noreferrer" className="mt-2 block min-h-11 font-semibold underline">Open invitation video</a>
    </figcaption> : (autoPlay && opened && (muted || blocked)) ? <figcaption className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
      <button type="button" onClick={() => void playWithSound()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white">
        {blocked ? <Play size={16}/> : <Volume2 size={16}/>}{blocked ? "Play invitation" : "Play with sound"}
      </button>
      <span>{blocked ? "Tap to start your invitation video." : "Your invitation starts muted. Tap for sound."}</span>
    </figcaption> : null}
  </figure>;
}
