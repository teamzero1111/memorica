# Photo invitations and royal emerald envelope

Hosts choose **Create from photos** in wedding setup or the Invitation cards tab. This mode requires a cover photo instead of a separate invitation file. Up to eight photos can be reordered, removed and selected as cover; the framing control defaults to preserving the whole photo. Names, optional parents/hashtags, dates, venue and ceremonies come from the event profile. Existing uploaded-card events keep their saved mode and files. New uploads in this photo workflow support JPEG, PNG and WebP, not video or HEIC.

Before upload, the browser resizes each photo to a maximum dimension of 1800px and encodes JPEG at no more than 1500 KiB. Original input is limited to 20 MiB. This also removes original image metadata; originals are not uploaded. Media stays in the existing shared EventAsset storage. No object-storage service, new API credential or database migration is needed for this release.

The first photo acts as the overall invitation for existing invitation selection and WhatsApp flows. Ceremonies can reuse it or retain their own specific card. Stored assets are validated against the event and their actual MIME metadata on save. Removing or replacing a photo in the editor changes references only after saving; it does not delete the stored asset.

**Preview guest invitation** opens an isolated mobile/desktop view with replay. The envelope, hero, event details and photo gallery use shared presentation components. Current unsaved form data is sent only to a same-origin iframe and is not stored in the URL. Preview RSVP/sign-in controls simulate responses locally and do not create guests, send messages or record opens. A separate server draft/publication system is not introduced: the existing Save action updates the live guest links, including when saving a draft on an already published event.

`/preview/payal-anukant` is a design demonstration with the couple’s names. It uses the couple’s locally supplied photos when present in the ignored `public/local-preview/` directory, otherwise a clearly labeled placeholder. These personal preview files are excluded from Git and are not published by pushing the code. Dates and venue are unannounced until supplied. It creates no event, guest or send records. `/preview/photo-invitation` is empty until the host editor supplies its current form details.

Guest URLs retain `/invite/{slug}?invitation={key}&guest={token}`. The approved WhatsApp template links to this interactive web invitation. Guests can open the envelope, see photos/details and RSVP without signing in. Optional Google sign-in appears after RSVP to request private updates. Signing in alone does not grant membership; existing server access checks remain. Existing uploaded image/PDF/video records continue to render.

The seal release, flap rotation, letter lift and reveal run for about 1.5 seconds. Keyboard opening, direct-view skip, focus transfer and reduced-motion support are included. No external animation service, fonts, audio or video are loaded.

Validation: TypeScript and production build; event journey, WhatsApp, anonymous invitation and isolated PostgreSQL photo/media access tests. Browser checks cover mobile envelope opening, photo preparation/upload, cover selection, unsaved preview, preview RSVP simulation and saving. No real invitations are sent during testing.
