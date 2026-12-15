# Video invitations

In **Invitation cards**, choose **Upload image, PDF or video**. Upload the overall event video, preview it and save the invitation changes. Each ceremony can reuse the overall invitation or have its own video/card. Couple Photos remain image-only; the photo-generated overall invitation still uses its cover photo.

## Formats and size

- MP4 and WebM, up to 4 MiB (shown as 4 MB in the interface).
- For the widest phone compatibility, export MP4 with H.264 video and AAC audio. Uploads do not transcode video. An MP4 container can still contain an unsupported codec; the preview/fallback explains how to export it.
- QuickTime MOV is rejected with an export-to-MP4 message. HEIC/AVIF photos remain rejected as photos, never mistaken for video.
- The size limit is enforced in the browser and again against detected video bytes on the server, even if the claimed file type is an image. It leaves multipart overhead below Vercel's default 4.5 MB request limit. Larger videos need a direct cloud upload flow; increasing only the form limit will not enable them.

The existing authorized media storage path is reused; no new schema, credentials or hosting services are required. Existing image/PDF and photo-gallery behavior is preserved.

## Guest playback

The public invitation includes the selected saved video without sign-in. No video plays behind the wax seal. After reveal it attempts muted inline playback, with native playback/seek controls and **Play with sound**. If autoplay is blocked, the guest gets **Play invitation** instead. If the file cannot be played, a clear export hint and an **Open invitation video** link remain available. Automatic playback with sound cannot be guaranteed by a website.

The same player is used in the host's full invitation preview and send-review preview. Editor/send-review thumbnails do not autoplay. Opening a WhatsApp invitation link displays the hosted video; the video is not sent as a WhatsApp media attachment and does not change the approved message template.

Video responses support single HTTP byte ranges, suffix/open-ended ranges, correct 206/416 responses, HEAD and streamed bodies. Authorization is checked before any range or metadata is returned. Unattached/incomplete setup media and private social/photo/receipt assets retain their existing protections.

## Verification

Isolated PostgreSQL tests cover detected MP4/WebM uploads, oversized and mislabelled video rejection, MOV rejection, overall/ceremony public reads, valid/invalid range requests, HEAD and private-media denial. Invitation-selection and WhatsApp payload tests pass. TypeScript and the production build pass; the pre-existing optional assistant dependency warning remains.

Browser verification used a public-domain MDN sample video and disposable local event/accounts: file-picker upload, host preview, explicit save, stopped media behind the seal, reveal-triggered muted playback, sound control, and signed-out guest playback at a 390px viewport without horizontal overflow. This is a browser/mobile-layout test, not a physical iPhone test. No real guest messages were sent.

References: [Vercel request/response limits](https://vercel.com/docs/functions/limitations), [browser autoplay guidance](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay).
