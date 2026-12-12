// Client-only: resize before uploading so a phone photograph fits the existing
// server upload path. Source files never leave the device before preparation.
export async function prepareInvitationPhoto(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose JPG, PNG or WebP photos. Export iPhone HEIC photos as JPG first.");
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("Choose a photo between 1 byte and 20 MB.");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("This photo could not be opened. Try a different JPG or PNG.")); });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("This photo has invalid dimensions.");
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo preparation is unavailable in this browser.");
    context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.76, 0.62, 0.48]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= 1500 * 1024) return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, {type:"image/jpeg"});
    }
    throw new Error("This photo is still too large after preparation. Choose a smaller image.");
  } finally { URL.revokeObjectURL(source); }
}
