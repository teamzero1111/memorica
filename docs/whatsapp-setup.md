# Memorica WhatsApp integration

In **Guests & Invitations**, select guests, click **Send WhatsApp invitation**, choose the overall/sub-event card, confirm opt-in, then press **Send invitation**. Copying personal links does not send messages or change guest invitation status. The Cards tab is for invitation uploads.

## Current scope

- Sends an approved text template containing the guest name, selected event title and personal invitation URL. The selected image/video/PDF card is shown on that URL, not attached to the WhatsApp message.
- Server checks a verified Google account and server-enforced event organizer permissions, complete event details, valid phone with country code, and selected invitation.
- Records consent confirmation, recipient and send result in `WhatsAppInvitation`.
- Prevents duplicate sends per guest and invitation. Explicit Meta failures can be retried; ambiguous network failures remain unconfirmed and cannot be blindly resent.
- “Accepted” means Meta accepted the request. Verified delivery reports can advance it to Sent, Delivered, Read or Failed. Refresh delivery status in Guests & Invitations to see recorded updates. Inbound replies and WhatsApp login OTPs are not implemented.
- Sends are user-triggered only. No real messages are sent by setup or automated tests.

## Local server configuration

Put secrets in the ignored `.env` file, never in chat, source code or `NEXT_PUBLIC_` variables:

```
WHATSAPP_PHONE_NUMBER_ID="your Meta Phone Number ID"
WHATSAPP_ACCESS_TOKEN="your token"
WHATSAPP_API_VERSION="v25.0"
WHATSAPP_INVITATION_TEMPLATE="memorica_event_invitation"
WHATSAPP_UPDATE_TEMPLATE="memorica_wedding_host_update" # also requires notification activation/approval flags
WHATSAPP_TEMPLATE_LANGUAGE="en_US"
MEMORICA_PUBLIC_URL="https://your-memorica-hostname.example"
```

The version above matches this app's Meta test console at setup time. Use an API version supported by your Meta app. Restart the server after changing configuration. The status endpoint exposes readiness and delivery states, never credentials.

The public URL must serve this same Memorica deployment and its database/media. A localhost address will not work on guests' phones. Do not point it to an unrelated deployment or expose a development server without reviewing its authentication first.

Every verified Google user who owns or co-manages an event can send its invitations.
Ordinary guests, unauthenticated users, pending accounts and non-Google-linked
accounts are blocked server-side. `WHATSAPP_HOST_USER_IDS` and
`WHATSAPP_HOST_EMAILS` are no longer read; existing values can be removed but do
not block sending. Meta credentials and the approved template are configured once
for the app. Adding hosts does not require an environment change or redeployment.

## Meta setup

1. Open Memorica in Meta for Developers → WhatsApp use case → Step 1. Try it out.
2. Generate a test access token yourself and store it in the local `.env`. Test tokens expire; use a suitable system-user token for production.
3. Add and verify test recipient numbers in Meta before testing sends from its test number.
4. Create and obtain approval for an invitation template with **three positional BODY parameters**, in this order: guest name, event title, full invitation URL. Use no header or buttons for this initial integration. Example body:

   `Hi {{1}}, you're invited to {{2}}. View your invitation and RSVP: {{3}}`

   Template category and approval are determined by Meta. Set its exact approved name and language in `.env`. Generic sample templates such as order confirmations do not match this contract.
5. Configure a reachable HTTPS Memorica URL, restart the server, then refresh the connection panel.
6. Use a test guest who has agreed to receive the invitation. Review the exact recipient and card before pressing Send.

Meta's test number is for approved test recipients. Production requires your sender setup and appropriate Meta permissions. No account settings, tokens, templates or messages are created automatically by this code.

References: [Meta Cloud API collection](https://www.postman.com/meta/whatsapp-business-platform/collection/wlk6lh4/whatsapp-cloud-api), [Meta message templates](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/).

## Local sample test without hosting

Set `WHATSAPP_TEST_RECIPIENTS` in the private `.env` to comma-separated international phone numbers already verified in Meta. In the local event’s Invitation Card & Share tab, choose a test recipient and click **Send WhatsApp sample**. This sends the approved `hello_world` template directly through Meta, without an event link or card. No HTTPS address or custom invitation template is needed for this sample.

The sample endpoint requires development mode, a localhost request with a matching Origin, and the signed-in event owner. Only configured recipients are allowed; attempts are limited to once a minute per user in the local process. This feature is disabled in production. The **Open WhatsApp** action still opens the regular WhatsApp app for manual sharing.

## Wedding celebration template

Use `WHATSAPP_INVITATION_TEMPLATE="memorica_wedding_celebration"` with language `en_US` only after Meta approves this template. Its three positional body parameters are **groom name, bride name, personal invitation URL**, with no header or buttons. Other template names retain the original guest-name/event-title/URL contract. This wedding template is blocked for non-wedding events or until both separate names are saved in Event details; existing combined couple names are never guessed or split. The selected overall/sub-event card remains encoded in the personal invitation URL.

Submitted wording (Marketing category; final category and approval controlled by Meta):

```
🌸 *Two hearts. One beautiful beginning.* 🌸

With joyful hearts, we invite you to celebrate the wedding of

🤵 *{{1}}* & 👰 *{{2}}*

Your presence, love and blessings would mean so much to us as we begin this new chapter. 💕

💌 Click the Memorica link below to explore the invitation, wedding celebrations, dates and venue details, and confirm your attendance:
{{3}}

✨ Come make memories with us!
```


Wedding invitations are sent from **Guests & Invitations** after selecting guests and a card. The **Invitation cards** tab is for managing uploaded cards. Co-admin email setup is described in [co-admin-email-setup.md](./co-admin-email-setup.md).

## Event update broadcasts

Submitted in Meta on 15 December 2026: `memorica_wedding_host_update`, English (US), ID `1470888518575211`. The list showed **Utility / In review** and successful submission. Sending has not been enabled. The generic new-post wording triggered a category mismatch recommending Marketing; the revised submission specifically concerns changed event details for a guest who confirmed attendance.

Submitted body (four positional BODY values, matching the existing transport):

```
Hi {{1}}, the host has updated the event details for {{2}}, which you confirmed attending.

Updated information: {{3}}

View details: {{4}}
This is a notification about your confirmed RSVP.
```

Use this only for genuine event-information changes (such as timing, venue or attendance instructions) for eligible opted-in attendees, after Meta approves the exact template/category. Do not configure it as a notification for every photo, social post or like/comment prompt. The existing explicit announcement toggle is not a content-classification gate; that scope must be enforced before any automatic posting integration is enabled. A call to action alone does not make a message Utility; see [Meta's category rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization).

Hosts and co-admins can tick **Notify guests on WhatsApp** while composing either a direct celebration post or an announcement in the celebration feed (off by default). Publishing **never sends a WhatsApp message** in this release. When the box is checked and the post publishes, the server prepares one durable `WhatsAppUpdateNotification` row per eligible recipient with status `prepared`; the composer shows the eligible count and says records were prepared, not sent. Unchecked posts, guest posts, pending posts, moderation, likes/reactions, comments and edits never prepare records. Publishing still succeeds if preparation fails, returning `notification.status: "error"`.

Recipient eligibility is server-enforced and shared with counts and approval preparation: the guest must belong to the event as the canonical guest record, be linked to a verified account, have RSVP Yes, have approved Wedding Circle access, not have a revoked membership, have a valid normalized WhatsApp number matching stored numbers, have explicit event-level WhatsApp-updates consent for that exact number, and not be opted out. Account-level consent, phone matching and organizer roles are not substitutes.

- **Post intents:** `postId` is set and `targetPath` is the stable link `/events/<slug>/posts/<postId>`, which scrolls to and highlights the post and survives Google sign-in.
- **Kinds and templates:** Organizer-declared factual wedding-information posts and announcements (and legacy `schedule`/`logistics` updates) use `kind: "host_update"` with intended template `memorica_wedding_host_update` (four positional BODY parameters — guest name, event title, short update text whitespace-collapsed and truncated to 60 characters, and post link; no header or buttons). Posts and announcements without that declaration use `kind: "general_post"` with `templateName: null`; they require a separate approved template before any future delivery. Never reuse the host-update template for photos or generic social activity.
- **Idempotency:** Unique `(postId, guestId)` (plus existing `(updateId, guestId)`) prevents duplicate intents per post/guest; `skipDuplicates` makes repeated preparation safe. The private notification worker processes prepared rows only after production activation; see the delivery setup below.
- **Existing transport only:** `src/lib/whatsapp.ts` and the signed delivery webhook are unchanged. Legacy `broadcastEventUpdate` remains for reference/tests, rejects non-`host_update` categories, and is not called by publishing routes.
- **Honest states:** `prepared` is not Accepted, Sent, Delivered or Failed. Future integration and the remaining template/worker work are documented in [timeline-notifications.md](./timeline-notifications.md).

## Delivery and failure reports

Set these **server-only Production variables in Vercel**, then redeploy:

```
WHATSAPP_APP_SECRET="App settings → Basic → App Secret for the app sending invitations"
WHATSAPP_WEBHOOK_VERIFY_TOKEN="a privately generated random token of at least 32 characters"
WHATSAPP_BUSINESS_ACCOUNT_ID="your WhatsApp Business Account ID"
```

The Business Account ID is optional additional validation; the existing Phone Number ID is always checked. Do not confuse the App Secret with the system-user access token. Never paste either secret into chat or commit it.

In Meta Developers → Memorica → WhatsApp Configuration (or Use cases → Customize → Configuration):

1. Set Callback URL to `https://YOUR_MEMORICA_HOST/api/webhooks/whatsapp`.
2. Enter the same `WHATSAPP_WEBHOOK_VERIFY_TOKEN` value, then Verify and save.
3. Subscribe to the `messages` webhook field.
4. Ensure this app is subscribed to the sending WhatsApp Business Account (`/{WABA_ID}/subscribed_apps`). Setting a callback alone does not prove the account subscription exists.

The callback verifies `X-Hub-Signature-256` against the exact request body using the App Secret before processing. It matches a message ID or a random per-attempt callback token, ignores other senders and unrelated messages, and never stores raw inbound messages or provider error details. Duplicate/out-of-order updates cannot regress Read/Delivered. A callback arriving before the send response cannot be overwritten by Accepted. Retried failures receive a new callback token so old reports cannot affect a new attempt. Accepted, pending and uncertain sends are not automatically retried. Opt-out failures block resend; marketing limit failures enforce at least 24 hours before an explicit retry.

Until these settings and subscriptions are active, accepted records stay delivery-unconfirmed. Enabling reports does not recover historical webhook notifications, so old invitations may remain unconfirmed. Do not resend accepted invitations merely to obtain a report.

References: [Meta webhook verification and signatures](https://developers.facebook.com/docs/graph-api/webhooks/getting-started), [WhatsApp message status reports](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status), [Meta error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes).

## Approval and timeline notification delivery

The private notification worker, approved template contracts, general-post template submission and production activation cutoff are documented in [whatsapp-notification-delivery.md](./whatsapp-notification-delivery.md). Keep flags disabled until configuration is complete. No new per-host credentials are needed.
