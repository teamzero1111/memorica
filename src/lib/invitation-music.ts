import type { EventMedia } from "./event-setup";

export const MUSIC_UPLOAD_MIME = "audio/mpeg";
export const MAX_INVITATION_MUSIC_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOADED_INVITATION_MUSIC_BYTES = 20 * 1024 * 1024;
export const MIN_MUSIC_CLIP_SECONDS = 1;
export const MAX_MUSIC_CLIP_SECONDS = 600;
export const MAX_MUSIC_START_SECONDS = 3600;
export const MUSIC_FILE_ACCEPT = "audio/mpeg,.mp3";

export interface BuiltinMusicTrack {
  id: string;
  title: string;
  mood: string;
  file: string;
  durationSeconds: number;
}

export const BUILTIN_MUSIC_TRACKS = [
  {
    id: "saffron-sunrise",
    title: "Saffron Sunrise",
    mood: "Warm plucked notes for a golden morning celebration",
    file: "/music/saffron-sunrise.mp3",
    durationSeconds: 40,
  },
  {
    id: "mehndi-glow",
    title: "Mehndi Glow",
    mood: "Gentle festive rhythm with soft tabla and strings",
    file: "/music/mehndi-glow.mp3",
    durationSeconds: 36,
  },
  {
    id: "shehnai-dreams",
    title: "Shehnai Dreams",
    mood: "A slow, auspicious melody with a sustained drone",
    file: "/music/shehnai-dreams.mp3",
    durationSeconds: 40,
  },
  {
    id: "marigold-evening",
    title: "Marigold Evening",
    mood: "Calm bells and lantern-lit chords for the reception",
    file: "/music/marigold-evening.mp3",
    durationSeconds: 48,
  },
  {
    id: "din-shagna-da",
    title: "Din Shagna Da",
    mood: "A heartfelt wedding-day anthem for the bride’s grand entry",
    file: "/music/din-shagna-da.mp3",
    durationSeconds: 215,
  },
  {
    id: "dulhee-dhire-dhire-chalio",
    title: "Dulhee Dhire Dhire Chalio",
    mood: "A gentle traditional wedding procession song for the bride’s send-off",
    file: "/music/dulhee-dhire-dhire-chalio.mp3",
    durationSeconds: 184,
  },
  {
    id: "laavan",
    title: "Laavan",
    mood: "Sacred wedding vows set to a serene, devotional melody",
    file: "/music/laavan.mp3",
    durationSeconds: 187,
  },
  {
    id: "suniyan-suniyan",
    title: "Suniyan Suniyan",
    mood: "A playful Punjabi celebration favourite for dancing and photos",
    file: "/music/suniyan-suniyan.mp3",
    durationSeconds: 210,
  },
  {
    id: "nindiya-ke-matal-dulha",
    title: "Nindiya Ke Matal Dulha",
    mood: "A tender folk lullaby for the groom’s side",
    file: "/music/nindiya-ke-matal-dulha.mp3",
    durationSeconds: 205,
  },
  {
    id: "jhumka-jhulaniya",
    title: "Jhumka Jhulaniya",
    mood: "A bright, upbeat folk track for the sangeet and dance floor",
    file: "/music/jhumka-jhulaniya.mp3",
    durationSeconds: 234,
  },
  {
    id: "kooch",
    title: "Kooch",
    mood: "A soulful ballad for emotional moments and memories",
    file: "/music/kooch.mp3",
    durationSeconds: 220,
  },
  {
    id: "o-mere-dil-ke-chain",
    title: "O Mere Dil Ke Chain",
    mood: "A warm classic romance for receptions and couple moments",
    file: "/music/o-mere-dil-ke-chain.mp3",
    durationSeconds: 229,
  },
] as const satisfies readonly BuiltinMusicTrack[];

export type BuiltinMusicTrackId = (typeof BUILTIN_MUSIC_TRACKS)[number]["id"];

export interface InvitationMusic {
  source: "library" | "upload";
  trackId: string | null;
  asset: EventMedia | null;
  startSeconds: number;
  clipSeconds: number;
  loop: boolean;
}

export function builtinMusicTrack(id: string | null | undefined): BuiltinMusicTrack | null {
  return BUILTIN_MUSIC_TRACKS.find((track) => track.id === id) || null;
}

export function isInvitationMusicMime(value: unknown): value is typeof MUSIC_UPLOAD_MIME {
  return value === MUSIC_UPLOAD_MIME;
}

export function isInvitationMusicFile(file: { type: string; name: string }): boolean {
  return file.type === MUSIC_UPLOAD_MIME || /\.mp3$/i.test(file.name);
}

export function invitationMusicSource(
  music: InvitationMusic | null | undefined,
): { src: string; title: string } | null {
  if (!music) return null;
  if (music.source === "library") {
    const track = builtinMusicTrack(music.trackId);
    return track ? { src: track.file, title: track.title } : null;
  }
  return music.asset
    ? { src: `/api/media/${music.asset.id}`, title: music.asset.name || "Background music" }
    : null;
}

/** Clamp the chosen window to the real audio length so seeking never overshoots. */
export function musicWindow(
  music: Pick<InvitationMusic, "startSeconds" | "clipSeconds">,
  durationSeconds?: number | null,
): { start: number; end: number } {
  const known = typeof durationSeconds === "number" && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? durationSeconds
    : null;
  const clip = Math.max(0.25, Number.isFinite(music.clipSeconds) ? music.clipSeconds : 0.25);
  if (known === null) {
    const start = Math.max(0, music.startSeconds || 0);
    return { start, end: start + clip };
  }
  const start = Math.min(Math.max(0, music.startSeconds || 0), Math.max(0, known - clip));
  return { start, end: Math.min(known, start + clip) };
}

/** Map a video playhead position onto the configured music window so both stay in sync. */
export function videoMusicPosition(
  music: Pick<InvitationMusic, "startSeconds" | "clipSeconds" | "loop">,
  videoTime: number,
  durationSeconds?: number | null,
): { position: number; within: boolean } {
  const { start, end } = musicWindow(music, durationSeconds);
  const length = Math.max(0.25, end - start);
  const time = Math.max(0, Number.isFinite(videoTime) ? videoTime : 0);
  if (music.loop) return { position: start + (time % length), within: true };
  if (time >= length) return { position: end, within: false };
  return { position: start + time, within: true };
}

export function formatMusicTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}
