# Inline PDF invitations

Guests see uploaded PDFs directly after opening the wax seal. Each page appears in the invitation's normal vertical scroll, at its original proportions and fitted to the available width. There is no extra open/download step or sign-in requirement. The same viewer is used in the host editor, full guest preview and invitation send review.

Existing saved PDF cards work without re-uploading. Overall and ceremony cards use the same media renderer. Images, video playback and RSVP/access rules retain their existing behavior.

## Implementation

- `InvitationPdf` loads PDF.js only when a PDF card is present. Its parsing worker, CMaps, fonts and image-decoder files are served locally from versioned `/pdfjs/` assets, generated during installation and production builds. No third-party document viewer receives the invitation.
- The first page prepares behind the seal. Other pages render near the viewport and release their canvases when far away. Canvas resolution is capped to limit phone memory use. Selectable text is rendered when the source PDF contains text; scanned PDFs retain their image content.
- Zoom controls enlarge the document within a horizontally scrollable viewer; Fit width restores the default. Vertical scrolling stays on the invitation page.
- Loading, retry, unreadable/password-protected PDF messages and a secondary Open original PDF link cover failures. Inline viewing is capped at 100 pages; longer documents retain the original-file link.
- Existing upload limits apply. PDF media responses stream and support byte ranges and HEAD, including existing files larger than Vercel's buffered-response limit. Authentication, event completion, attachment and private-media checks run before any bytes are returned. Range reads do not make private files public.
- The viewer does not run PDF JavaScript or enable XFA forms. Interactive PDF forms and embedded links are not part of this invitation viewer.

## Validation

- Isolated media tests cover a 5 MiB PDF, full and partial reads, HEAD, invalid ranges, host previews, unpublished cards and private receipts. Existing image/video upload and access tests remain in the same suite.
- Phone-sized browser verification at 390 × 844: unsigned guest seal reveal, a three-page PDF with portrait, landscape and scanned-image pages, page scrolling, zoom and fit width, no default page overflow, host upload/editor preview and full guest preview.
- An invalid PDF shows the retry/original-file fallback; replacing it with a valid file recovers the preview.
- TypeScript, WhatsApp tests and an isolated production build are required before release. A real iPhone/Android check remains useful before production rollout; desktop viewport emulation is not a real-device test.

No production database change or new environment variable is required.
