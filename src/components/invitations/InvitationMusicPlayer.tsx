"use client";

import { Music, Pause, Play } from "lucide-react";
import { useInvitationMusic } from "./InvitationMusicContext";

export default function InvitationMusicPlayer() {
  const player = useInvitationMusic();
  if (!player || !player.music || !player.source) return null;
  const { playing, blocked, failed, source, toggle } = player;
  const title = source.title || "Background music";

  return (
    <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 print:hidden">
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
