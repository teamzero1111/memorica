import QRCode from "qrcode";
import { FLORAL_WEDDING, type Artwork, type InvitationScene } from "./catalog";
import { MAX_INVITATION_VIDEO_BYTES } from "../invitation-video";

const WIDTH = 540;
const HEIGHT = 960;
const PAPER = "#fff5e2";
const INK = "#64232b";

export function loadInvitationImage(source: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = source;
  return image.decode().then(() => image);
}

const FRAME_WIDTH = 450;
const FRAME_HEIGHT = 800;
const scriptFont = '"Snell Roundhand", "Brush Script MT", Georgia, serif';
const bodyFont = "Georgia, serif";

export async function loadFloralWeddingArtwork(photoUrl: string, rsvpUrl: string) {
  const [plateEntries, photo, rsvp] = await Promise.all([
    Promise.all(FLORAL_WEDDING.artwork.map(async (art) => [
      art, await loadInvitationImage(`/invitation-templates/${FLORAL_WEDDING.id}/${art}.webp`),
    ] as const)),
    loadInvitationImage(photoUrl),
    QRCode.toCanvas(rsvpUrl, { errorCorrectionLevel: "M", margin: 4, scale: 6 }),
  ]);
  const portrait = document.createElement("canvas");
  portrait.width = 390;
  portrait.height = 500;
  const context = portrait.getContext("2d");
  if (!context) throw new Error("Photo rendering is unavailable in this browser.");
  cropToFrame(context, photo, 0, 0, portrait.width, portrait.height);
  const mask = context.createRadialGradient(195, 265, 145, 195, 250, 255);
  mask.addColorStop(0, "black");
  mask.addColorStop(1, "transparent");
  context.globalCompositeOperation = "destination-in";
  context.fillStyle = mask;
  context.fillRect(0, 0, portrait.width, portrait.height);
  return { plates: Object.fromEntries(plateEntries) as Record<Artwork, HTMLImageElement>, portrait, rsvp };
}

function textLines(context: CanvasRenderingContext2D, value: string, y: number, maxSize: number, maxLines: number, font: string) {
  const width = FRAME_WIDTH - 66;
  let size = maxSize;
  let rows: string[] = [];
  do {
    context.font = `${size}px ${font}`;
    rows = [""];
    for (const word of value.split(/\s+/)) {
      const last = rows.length - 1;
      const next = rows[last] ? `${rows[last]} ${word}` : word;
      if (rows[last] && context.measureText(next).width > width) rows.push(word);
      else rows[last] = next;
    }
    if (rows.length <= maxLines && rows.every((line) => context.measureText(line).width <= width)) break;
    size -= 2;
  } while (size >= 14);
  context.font = `${Math.max(14, size)}px ${font}`;
  if (rows.length > maxLines) rows.splice(maxLines - 1, rows.length, rows.slice(maxLines - 1).join(" "));
  rows.forEach((line, index) => context.fillText(line, FRAME_WIDTH / 2, y + index * (Math.max(14, size) + 6), width));
  return y + (rows.length - 1) * (Math.max(14, size) + 6);
}

function cropToFrame(context: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.min(image.naturalWidth / width, image.naturalHeight / height);
  const sw = width * scale;
  const sh = height * scale;
  context.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, width, height);
}

type ArtworkSet = Awaited<ReturnType<typeof loadFloralWeddingArtwork>>;

export function drawFloralWeddingScene(context: CanvasRenderingContext2D, scene: InvitationScene, artwork: ArtworkSet, time = 0) {
  context.fillStyle = "#fff7ea";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.save();
  context.translate((WIDTH - FRAME_WIDTH) / 2, (HEIGHT - FRAME_HEIGHT) / 2);
  if (scene.art === "couple") {
    context.fillStyle = PAPER;
    context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  } else {
    const plate = scene.art === "rsvp" ? "closing" : scene.art;
    context.drawImage(artwork.plates[plate], 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  }

  context.fillStyle = INK;
  context.textAlign = "center";
  context.textBaseline = "middle";
  if (scene.art === "couple") {
    const firstEnd = textLines(context, scene.names[0], 94, 69, 2, scriptFont);
    const ampersand = firstEnd + 44;
    textLines(context, "&", ampersand, 25, 1, bodyFont);
    const secondEnd = textLines(context, scene.names[1], ampersand + 47, 69, 2, scriptFont);
    const top = Math.max(240, secondEnd + 32);
    context.drawImage(artwork.portrait, 18, top, 414, 700 - top);
    if (scene.detail) textLines(context, scene.detail, 730, 25, 2, bodyFont);
  } else if (scene.art === "birthplaces") {
    const first = scene.entries[0];
    const second = scene.entries[1];
    textLines(context, first.text, 92, 63, 2, scriptFont);
    if (second) textLines(context, second.text, 685, 63, 2, scriptFont);
  } else if (scene.art === "family") {
    textLines(context, scene.heading, 143, 21, 1, bodyFont);
    scene.entries.forEach(({ label, text }, index) => {
      const end = textLines(context, label, 204 + index * 200, 55, 1, scriptFont);
      if (text) {
        textLines(context, index === 0 ? "Son of" : "Daughter of", end + 46, 18, 1, bodyFont);
        textLines(context, text, end + 75, 22, 2, bodyFont);
      }
    });
    textLines(context, "weds", 351, 25, 1, scriptFont);
    textLines(context, "Please join us in celebrating their wedding.", 590, 22, 2, bodyFont);
  } else if (scene.art === "rsvp") {
    const titleEnd = textLines(context, scene.heading, 117, 56, 2, scriptFont);
    const addressEnd = scene.address ? textLines(context, scene.address, titleEnd + 36, 21, 3, bodyFont) : titleEnd;
    const qrTop = Math.max(243, addressEnd + 25);
    const qrGridSize = artwork.rsvp.width / 6;
    const qrSize = Math.floor(168 / qrGridSize) * qrGridSize;
    context.imageSmoothingEnabled = false;
    context.drawImage(artwork.rsvp, Math.floor((FRAME_WIDTH - qrSize) / 2), qrTop, qrSize, qrSize);
    context.imageSmoothingEnabled = true;
    textLines(context, scene.detail, qrTop + qrSize + 23, 19, 1, bodyFont);
    textLines(context, scene.names, qrTop + qrSize + 57, 36, 1, scriptFont);
    if (scene.hashtag) textLines(context, scene.hashtag, qrTop + qrSize + 89, 17, 1, bodyFont);
  } else if (scene.art !== "opening") {
    const titleEnd = textLines(context, scene.heading, 184, 69, 2, scriptFont);
    textLines(context, scene.detail, titleEnd + 42, 22, 1, bodyFont);
  }

  if (scene.petals || scene.art === "opening") {
    for (let index = 0; index < 14; index++) {
      const x = (index % 2 ? 417 : 32) + 12 * Math.sin(index + time * 1.7);
      const y = 140 + (index * 173 + time * 64) % 600;
      context.fillStyle = index % 3 === 0 ? "#edac61" : "#d8797a";
      context.beginPath();
      context.ellipse(x, y, 4, 2, index + time, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();

  context.strokeStyle = "#b88637";
  context.lineWidth = 1;
  context.strokeRect(14.5, 15.5, WIDTH - 29, HEIGHT - 31);
  context.strokeStyle = "#c59a58";
  context.strokeRect(18.5, 19.5, WIDTH - 37, HEIGHT - 39);
  for (const [x, y, sx, sy] of [[21, 22, 1, 1], [519, 22, -1, 1], [21, 938, 1, -1], [519, 938, -1, -1]]) {
    context.save();
    context.translate(x, y);
    context.scale(sx, sy);
    context.drawImage(artwork.plates.corner, 0, 0, 60, 52);
    context.restore();
  }
}

export function createInvitationCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return canvas;
}

export function invitationSceneAt(scenes: InvitationScene[], seconds: number) {
  let index = 0;
  while (index < scenes.length - 1 && seconds >= scenes[index].seconds) {
    seconds -= scenes[index].seconds;
    index++;
  }
  return { index, elapsed: seconds };
}

export function drawInvitationTimeline(context: CanvasRenderingContext2D, scenes: InvitationScene[], artwork: ArtworkSet, time: number) {
  const { index, elapsed } = invitationSceneAt(scenes, time);
  drawFloralWeddingScene(context, scenes[index], artwork, elapsed);
  if (index && elapsed < 0.38) {
    context.globalAlpha = 1 - elapsed / 0.38;
    context.fillStyle = PAPER;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.globalAlpha = 1;
  }
}

export async function renderInvitationVideo(
  scenes: InvitationScene[],
  artwork: ArtworkSet,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<File> {
  signal.throwIfAborted();
  const canvas = createInvitationCanvas();
  const context = canvas.getContext("2d");
  if (!context || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
    throw new Error("Video export is unavailable in this browser. Try a recent version of Safari or Chrome.");
  }
  const mime = ["video/mp4;codecs=avc1.42001f", "video/mp4", "video/webm;codecs=vp8", "video/webm"]
    .find((option) => MediaRecorder.isTypeSupported(option));
  if (!mime) throw new Error("This browser does not support MP4 or WebM video export.");

  const duration = scenes.reduce((total, scene) => total + scene.seconds, 0);
  const videoBitsPerSecond = Math.min(950_000, Math.floor(MAX_INVITATION_VIDEO_BYTES * 8 * 0.77 / duration));
  drawInvitationTimeline(context, scenes, artwork, 0);
  const stream = canvas.captureStream(20);
  let animation = 0;
  let removeListeners = () => {};
  try {
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond });
    const video = await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let size = 0;
      const cancel = () => {
        if (recorder.state !== "inactive") recorder.stop();
        reject(signal.reason);
      };
      const onVisibilityChange = () => {
        if (document.visibilityState !== "hidden") return;
        if (recorder.state !== "inactive") recorder.stop();
        reject(new Error("Keep this tab in view while generating the video, then try again."));
      };
      signal.addEventListener("abort", cancel, { once: true });
      document.addEventListener("visibilitychange", onVisibilityChange);
      removeListeners = () => {
        signal.removeEventListener("abort", cancel);
        document.removeEventListener("visibilitychange", onVisibilityChange);
      };
      recorder.onerror = () => reject(new Error("The browser could not export your invitation. Please try again."));
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
        size += data.size;
        if (size > MAX_INVITATION_VIDEO_BYTES) {
          if (recorder.state !== "inactive") recorder.stop();
          reject(new Error("The video is over 4 MB. Try exporting a single ceremony or using a different browser."));
        }
      };
      recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] }));
      recorder.start(1000);
      const startedAt = performance.now();
      function frame(now: number) {
        if (recorder.state !== "recording") return;
        const elapsed = (now - startedAt) / 1000;
        drawInvitationTimeline(context!, scenes, artwork, Math.min(elapsed, duration - 0.001));
        onProgress(Math.min(100, Math.floor(elapsed / duration * 100)));
        if (elapsed >= duration) recorder.stop();
        else animation = requestAnimationFrame(frame);
      }
      animation = requestAnimationFrame(frame);
    }).finally(() => {
      cancelAnimationFrame(animation);
      if (recorder.state !== "inactive") recorder.stop();
    });
    if (!video.size) throw new Error("The exported video was empty. Please try again.");
    return new File([video], `floral-wedding.${video.type === "video/mp4" ? "mp4" : "webm"}`, { type: video.type });
  } finally {
    removeListeners();
    stream.getTracks().forEach((track) => track.stop());
  }
}
