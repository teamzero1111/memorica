# WhatsApp approval and timeline delivery

## Production configuration

Reuse the existing server-only Meta access token, Phone Number ID, API version, public HTTPS origin and signed webhook configuration. Notification sending does not require an invitation template or a per-host credential.

The two Utility templates below were confirmed APPROVED through Meta on 16 December 2026. General timeline notifications use a separate Marketing template, submitted the same day (ID `1562995305678901`); its approval must be confirmed before enabling it.

```
WHATSAPP_NOTIFICATIONS_START_AT=<UTC activation timestamp, e.g. 2026-12-16T12:00:00.000Z>
WHATSAPP_APPROVAL_TEMPLATE=memorica_guest_access_approved
WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE=en_US
WHATSAPP_APPROVAL_TEMPLATE_APPROVED=true
WHATSAPP_TIMELINE_DELIVERY_ENABLED=true
WHATSAPP_UPDATE_TEMPLATE=memorica_wedding_host_update
WHATSAPP_UPDATE_TEMPLATE_LANGUAGE=en_US
WHATSAPP_UPDATE_TEMPLATE_APPROVED=true
WHATSAPP_POST_TEMPLATE=memorica_wedding_timeline_post
WHATSAPP_POST_TEMPLATE_LANGUAGE=en_US
WHATSAPP_POST_TEMPLATE_APPROVED=false
```

Set `WHATSAPP_POST_TEMPLATE_APPROVED=true` only after Meta shows that exact English-US template as approved. Redeploy to apply environment changes. Keep all delivery flags false while deploying schema/code changes; set a fresh activation timestamp when enabling production. Jobs created before that cutoff are cancelled instead of unexpectedly sending a backlog. To activate general posts on their own, set `WHATSAPP_POST_NOTIFICATIONS_START_AT` to a fresh UTC timestamp. This overrides the shared cutoff for general posts only. To activate announcements separately, set `WHATSAPP_UPDATE_NOTIFICATIONS_START_AT` to a fresh UTC timestamp. Leave the shared cutoff unchanged so approvals retain their existing behavior. Previously queued announcements using the general-post template are cancelled as well. Preview/local environments do not receive the private production schedule.

For a production activation, set `WHATSAPP_POST_VERIFY_SENDER_ON_BUILD=true` alongside the fresh general-post cutoff and `WHATSAPP_POST_EXPECTED_PHONE_NUMBER_ID` set to the connected Meta sender ID. The build must pass a read-only Meta sender lookup before it can go live. The check uses Vercel's stored token without printing it and never sends a message. For announcement activation, use `WHATSAPP_UPDATE_VERIFY_SENDER_ON_BUILD=true` instead and the same verified sender ID setting. Turn off the one-time build verification toggle after the rollout.

## Template contracts

- Approval: two body parameters (guest name, event title), and URL button index 0. The approved fixed prefix is `https://memorica-gamma.vercel.app/events/`; suffix `<encoded slug>/social`. Changing an environment URL does not rewrite Meta's approved prefix.
- Event-detail update: four body parameters (guest name, event title, concise update, post URL). Hosts choose Announcement for factual wedding information such as timing, dress code, venue, or travel arrangements. The Post composer also offers the wedding-information checkbox for a factual wedding update. General photos and social updates use the general-post template.
- General timeline post: three body parameters (guest name, event title, post URL), no header/button. Template body: “Hi {{1}}, there is a new post from the host of {{2}}. View the post in your Wedding Circle: {{3}} You are receiving this because you opted in to wedding updates.” Original line breaks remain in Meta.

## Queue behavior

The organizer timeline composer starts with Notify guests on WhatsApp checked. Organizers can clear it for each post or announcement. Publishing with it checked first prepares one durable row per eligible post/guest. Once those records are saved, an immediate, post-specific task is registered with Vercel `waitUntil()`: it starts sending without holding up the publishing response, processing up to 100 recipients with at most five sends in parallel and a 170-second time budget. The publishing functions allow 240 seconds. Any records not claimed within that bound remain prepared for the scheduled backup. No extra environment variables or database migration are required. See [Vercel background task support](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil). The new `whatsapp-notifications` private schedule runs every 15 minutes with the Hobby-required 15-minute jitter allowance (plus provider execution time), processing approval queues and timeline records left unfinished by immediate delivery, in bounded batches. Existing marketing invitation retries retain their independent 15-minute schedule. The handler has only `schedule/v1beta` access; the normal catch-all API cannot dispatch it.

The worker rechecks current event/account/guest, approval, Yes RSVP, current communication number, exact-number event consent and sender opt-outs. It checks the post is still approved, belongs to the same event, has an organizer author, and links to its canonical private post route. Changed consent, revoked access, mismatched event/post, removed content or disabled configuration cannot result in a send. Event-detail notifications expire after the event cutoff; newly published general posts may cover memories after the wedding. Timeline jobs expire after 24 hours; approval jobs expire after seven days and respect their existing event cutoff.

Claims use compare-and-set and a fresh attempt token. Meta's message ID means Accepted, not Delivered. Early signed webhooks cannot be overwritten by the HTTP response. Stale Sending becomes Unconfirmed, not a new send. Neither Accepted/Sent/Failed nor ambiguous Unconfirmed jobs are automatically resent. General posts respect the sender/recipient marketing cooldown; Meta 131050 records an opt-out for subsequent notifications, and 131049 imposes the existing 24-hour recipient cooldown.

The approval preparation retry remains preparation-only, even after delivery is enabled. Approval never depends on notification success. Pending, No/Maybe, revoked, unverified or non-consenting guests cannot receive either kind of notification.

## Validation

`tests/whatsapp-notifications.cjs` exercises real isolated PostgreSQL outbox records with mocked Meta transport: concurrent workers, disabled/unapproved templates, activation cutoff, payloads and protected post links, early reports, revoked access, changed consent, stale/unknown sends, provider errors, cooldowns and opt-outs. Existing approval, delivery, public invitation, post focus and WhatsApp payload tests remain required. Never run test jobs against the production database.

Immediate dispatch validation: `tests/whatsapp-immediate.cjs` verifies the lifetime hook, non-blocking publishing and failure isolation; publishing-route tests verify organizer/opt-in gates; worker tests verify post-scoped queues, bounded concurrency and atomic dedupe against another worker. All transport calls are simulated.
