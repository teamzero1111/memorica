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

function loadTemplateArt(art: Artwork) {
  return loadInvitationImage(`/invitation-templates/${FLORAL_WEDDING.id}/${FLORAL_WEDDING.artwork[art]}.webp`);
}

export async function loadFloralWeddingArtwork(photoUrl: string, rsvpUrl: string) {
  const [garland, blessing, garden, haldi, varmala, couple, rsvp] = await Promise.all([
    loadTemplateArt("garland"),
    loadTemplateArt("blessing"),
    loadTemplateArt("garden"),
    loadTemplateArt("haldi"),
    loadTemplateArt("varmala"),
    loadInvitationImage(photoUrl),
    QRCode.toCanvas(rsvpUrl, { errorCorrectionLevel: "M", margin: 4, scale: 6 }),
  ]);
  return { garland, blessing, garden, haldi, varmala, couple, rsvp };
}

const titleFont = "Georgia, serif";
const bodyFont = "system-ui, sans-serif";

function textLines(context: CanvasRenderingContext2D, value: string, y: number, maxSize: number, maxLines: number, font: string) {
  const width = WIDTH - 106;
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
  rows.forEach((line, index) => context.fillText(line, WIDTH / 2, y + index * (Math.max(14, size) + 6), width));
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
  context.fillStyle = PAPER;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.drawImage(artwork.garland, 0, 0, WIDTH, 151);
  context.strokeStyle = "#be8a51";
  context.lineWidth = 1;
  context.strokeRect(19.5, 19.5, WIDTH - 39, HEIGHT - 39);
  context.strokeRect(25.5, 25.5, WIDTH - 51, HEIGHT - 51);
  context.fillStyle = INK;
  context.textAlign = "center";
  context.textBaseline = "middle";
  textLines(context, scene.kicker.toUpperCase(), 195, 19, 1, bodyFont);
  const titleEnd = textLines(context, scene.heading, 258, 50, 3, titleFont);
  if (scene.detail && scene.art !== "rsvp") textLines(context, scene.detail, titleEnd + 45, 24, 2, bodyFont);

  if (scene.art === "couple") {
    const top = Math.max(372, titleEnd + 78);
    const height = 848 - top;
    context.save();
    context.beginPath();
    context.roundRect(76, top, 388, height, [190, 190, 18, 18]);
    context.clip();
    cropToFrame(context, artwork.couple, 76, top, 388, height);
    context.restore();
    context.beginPath();
    context.roundRect(70, top - 6, 400, height + 12, [196, 196, 22, 22]);
    context.lineWidth = 2;
    context.stroke();
  } else if (scene.art === "rsvp") {
    cropToFrame(context, artwork.garden, 28, 695, 484, 224);
    const qrSize = Math.floor(234 / (artwork.rsvp.width / 6)) * (artwork.rsvp.width / 6);
    context.imageSmoothingEnabled = false;
    context.drawImage(artwork.rsvp, Math.floor((WIDTH - qrSize) / 2), 412, qrSize, qrSize);
    context.imageSmoothingEnabled = true;
    textLines(context, scene.detail, 668, 25, 1, bodyFont);
  } else {
    const image = artwork[scene.art];
    const top = Math.max(386, titleEnd + 78);
    const height = Math.min(472, 903 - top);
    if (scene.art === "blessing") {
      const ratio = Math.min(470 / image.naturalWidth, height / image.naturalHeight);
      const width = image.naturalWidth * ratio;
      const fittedHeight = image.naturalHeight * ratio;
      context.drawImage(image, (WIDTH - width) / 2, top + (height - fittedHeight) / 2, width, fittedHeight);
    } else {
      cropToFrame(context, image, 35, top, 470, height);
    }
  }

  if (scene.petals) {
    for (let index = 0; index < 14; index++) {
      const left = index % 2 === 0;
      const x = (left ? 47 : 493) + 12 * Math.sin(index + time * 1.7);
      const y = 285 + (index * 173 + time * 64) % 610;
      context.fillStyle = index % 3 === 0 ? "#edac61" : "#d8797a";
      context.beginPath();
      context.ellipse(x, y, 5, 2.5, index + time, 0, Math.PI * 2);
      context.fill();
    }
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
