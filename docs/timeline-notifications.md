# Timeline post & approval notification intents

Publishing records notification intent. The private worker now delivers eligible notifications after their approved templates and production activation flags are configured. Delivery stays disabled by default. See [whatsapp-notification-delivery.md](./whatsapp-notification-delivery.md) for the current integration and activation instructions; the sections below describe the preparation layer.

## What changed

- `src/lib/notification-recipients.ts` is the single server-side eligibility implementation used by recipient counts and notification preparation. The pure predicate lives in `src/lib/guest-access.ts` (`isEligibleWhatsAppNotificationRecipient`).
- Approval decisions (`src/lib/guest-approvals.ts`) commit first, then prepare notification records in `src/lib/whatsapp-approvals.ts` outside the decision transaction. Preparation or delivery failures never roll back Wedding Circle access. Unique `(guestId, approvalVersion)` plus `skipDuplicates` makes repeated/concurrent approval clicks idempotent. Pending and declined requests never get a record.
- Timeline publishing records durable `WhatsAppUpdateNotification` rows with status `prepared`:
  - Direct organizer post: `POST /api/weddings/[id]/social` with `notifyWhatsApp: true`.
  - Organizer announcement: `POST /api/weddings/[id]/updates` with `notifyWhatsApp: true`. The mirrored feed `SocialPost` is resolved after publishing.
  - Guest posts, pending posts, moderation, reactions, comments and edits never enter either preparation path.
  - Preparation failure leaves the published post/update intact and returns `notification.status: "error"` with `deliveryEnabled: false`.
- Recipient counts (`getSocialHubData` → `broadcast.eligibleCount` / `recipientCount`) use the exact same eligibility function as preparation.

## Eligibility rules (server-enforced)

A guest is eligible only when all are true:

1. The guest belongs to the event and is the account's canonical guest record (`accountGuest`).
2. The guest is linked to a verified account.
3. RSVP is `yes`.
4. Wedding Circle access is `approved` and event membership is not `revoked`.
5. A valid normalized WhatsApp number exists, and guest/account stored numbers match the same normalized recipient.
6. Explicit event-level WhatsApp-updates consent exists for that exact normalized number (`Guest.whatsappConsentAt` and `Guest.whatsappConsentPhone`).
7. The recipient is not opted out for the sender phone number ID.

The account-level `User.whatsappConsentAt`, a phone match, or an organizer role never substitutes for these guest-level rules. Changing the WhatsApp number clears event consent.

## Kinds, templates and links

- `kind: "host_update"` is used for organizer-declared factual wedding-information posts and announcements. Legacy `schedule` and `logistics` updates retain this mapping. Intended template: `memorica_wedding_host_update`; `templateName` is populated in the intent. The existing four-parameter contract is guest name, event title, short update text (≤60 chars), and post link. Do not reuse this template for social/photo activity.
- `kind: "general_post"` is used for posts and announcements not explicitly marked as wedding-information updates. `templateName` and `templateLanguage` stay `null` until a separate general-post template is approved.
- `targetPath` stores the stable post permalink `/events/<slug>/posts/<postId>` (`src/lib/post-links.ts`). The post route renders the feed focused on and highlighting that post. Navigating between two post links in the same event reloads for the new `focusPostId`, loads older posts outside the latest 80 feed entries by id, ignores stale responses and scrolls/highlights only the selected post (instant when reduced motion is requested). Google sign-in returns to the same path through the existing `safeReturnTo` allowlist.
- Migration `202612160001_post_notification_intents` makes `updateId` nullable and adds `postId`, `post` relation, `kind`, `templateName`, `templateLanguage`, `targetPath`, unique `(postId, guestId)` and index `(postId, status)`.

## Message states

`prepared` means only that a durable record exists. It is not Accepted, Sent, Delivered or Failed. The composer and approval review UI say records were prepared and explicitly state that no WhatsApp messages were sent. Delivery states remain:

- `waiting_configuration` / `queued` / `prepared`: not handed to Meta.
- `sending`: atomically claimed by a future sender.
- `accepted`: Meta returned a message ID; not proof of delivery.
- `sent` / `delivered` / `read` / `failed`: only from signed webhook status reports.
- `unconfirmed` / `cancelled`: ambiguous send or invalidated intent; never auto-resent.

## Delivery integration

The delivery implementation is now complete and disabled by default. See [whatsapp-notification-delivery.md](./whatsapp-notification-delivery.md) for production flags, the activation cutoff, exact template contracts and the private 15-minute schedule.

- Approval delivery uses `memorica_guest_access_approved` after an eligible guest is approved. Preparation retry remains preparation-only.
- `src/lib/whatsapp-timeline.ts` drains prepared timeline records with atomic claims, fresh attempt tokens, eligibility/consent rechecks, source-post validation and protected post links. A provider acceptance is never presented as delivery.
- The worker never automatically resends accepted, sent, failed or unconfirmed notification records. Signed reports handle final delivery and opt-outs.
- General timeline posts require `memorica_wedding_timeline_post`, submitted to Meta as Marketing on 16 December 2026; leave its approval flag false until its exact contract is confirmed approved. Do not substitute the Utility event-detail template.
- Publishing saves notification records, then starts a bounded immediate delivery task for the newly published post. The 15-minute worker remains a backup. The UI distinguishes queued delivery from waiting-for-setup records, and organizers can explicitly mark factual wedding-information posts and announcements; social/photo alerts use the separate general-post template.
- A fresh `WHATSAPP_NOTIFICATIONS_START_AT` is required on activation so historical prepared records are not unexpectedly sent. No live send is needed to test the implementation.

## Local verification

Use an isolated PostgreSQL database and mocks; no live Meta calls are needed:

```
TEST_DATABASE_URL='postgresql://...' node tests/post-notifications.cjs
TEST_DATABASE_URL='postgresql://...' node tests/guest-update-access.cjs
TEST_DATABASE_URL='postgresql://...' node tests/guest-approvals.cjs
node tests/post-focus-navigation.cjs
node tests/whatsapp.cjs
```

`tests/post-notifications.cjs` mocks the WhatsApp module and asserts zero transport calls while covering strict eligibility, counts, idempotent preparation, checkbox behavior, host-update vs general-post kinds, stable post links, older-post focus loading, publish failure isolation, and non-triggering actions. `tests/post-focus-navigation.cjs` exercises reloading and scroll/highlight when the selected post changes within one event, stale-response rejection, reduced-motion scrolling and notification wording ("valid WhatsApp number"). `tests/guest-approvals.cjs` covers concurrent approval dedupe, pending/declined exclusion, approval surviving preparation failure, and owner/co-admin retry outcomes (prepared, already prepared, no longer eligible, preparation failed, concurrent retry dedupe, unauthorized rejection and zero sends).
