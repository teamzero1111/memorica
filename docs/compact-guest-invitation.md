# Compact guest invitation

Public invitation URLs retain their event, ceremony and personal-guest parameters. Viewing the card, photos, dates and venue requires no account. The new opening is a short wax-seal dissolve without a paper flap. Reduced-motion users skip it. Opened state is retained per event/card in the current browser tab, including the return from Google sign-in. Previews deliberately replay.

The shared invitation body is used by the live guest page and the host’s mobile/desktop iframe preview. Couple Photos is optional for either uploaded cards or photo-generated invitations, up to eight images; existing images and card choices are retained. The carousel has swipe, previous/next controls and a count, without automatic advancement. Empty galleries stay hidden. Ceremonies expand on request.

## RSVP and identity

- The public POST boundary in `guest-rsvp.ts` requires a verified Google account with an email, name and valid account `whatsappPhone`. Body-supplied names, emails, phone numbers and party sizes are ignored.
- The WhatsApp number is an unverified contact field, never an identity credential. Matching it cannot claim an existing guest record or grant event membership. Personal links retain atomic first-claim ownership; verified email matching remains supported.
- First sign-in asks for any missing name/WhatsApp number. WhatsApp-message consent is a separate optional choice; saving the number does not silently grant consent. Contact details can be edited from RSVP. No OTP or number-registration lookup is introduced.
- Clicking any RSVP opens Google sign-in immediately for unsigned guests. After sign-in and profile completion, return to Submit RSVP with the choice preselected. Yes requires a valid arrival date or explicitly checking the initially unchecked confirm-later option. Departure is no longer collected. No and Maybe have no dates. Existing guest-count and note data are preserved rather than erased.
- Responses/date selections are retained in tab-local session storage for 30 minutes across Google sign-in. No contact details are stored in this draft. Signing in never submits an RSVP automatically; the guest confirms explicitly.
- A top Join for updates banner and explicit RSVP choices offer sign-in. There is no scroll-triggered popup. Signed-in guests skip sign-in. Confirmed Yes redirects ordinary guests to the Invited events dashboard; No/Maybe stay on the basic invitation with Change RSVP. Only Yes grants private feed/update/media access; owner/co-admin permissions remain role-based. Account membership alone never grants guest-feed access.
- Host previews are non-sending simulations. Their RSVP/sign-in actions never authenticate, record an opening or save a response.

## Validation

`tests/guest-rsvp.cjs` uses an isolated PostgreSQL schema and mocked request authentication. It covers unauthorized requests, profile completion, spoofed identity/count fields, contact-only numbers, opt-in, date validation, response updates, preserved historical fields and cross-account invitation ownership. Existing public-access, photo, preview, Google-auth, invitation-claim and WhatsApp tests remain applicable. No live messages are sent by these tests.

## Yes-only updates

`guest-access.ts` centralizes attendance access and selection of the account’s canonical guest record, preventing an old duplicate Yes from bypassing a newer No/Maybe. Dashboard and direct private APIs follow the same decision. Existing post and RSVP records are retained. WhatsApp broadcasts/counts use canonical Yes recipients (or existing organizer roles), verified linked accounts, valid numbers, explicit messaging consent and recipient opt-outs. Eligibility is rechecked before dispatch; a queued attempt is cancelled if the guest becomes ineligible. Messages already handed to Meta cannot be recalled. No new template is enabled by this change.
