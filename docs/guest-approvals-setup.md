# Wedding Circle approval notifications

Guest approval works without these messaging settings. Keep approval messaging disabled until Meta approves the exact contract below. This uses the existing business sender, access token, HTTPS deployment and signed `messages` webhook; no new per-host credentials are needed.

## Separate Meta template

Submitted `memorica_guest_access_approved` in English (US) on 15 December 2026 under Utility. Meta confirmed **APPROVED / Utility** on 16 December 2026. Template ID: `1735312604682126`. The existing invitation and RSVP templates were not changed. Keep sending disabled until its approval and category are confirmed.

Body, with positional parameters:

```
You’re in, {{1}}! 🎉
Your request to join {{2}} on Memorica has been approved.
```

Sample values: `Reena`, `Payal weds Anukant`.

One dynamic website button at index 0:

- Label: `Open Wedding Circle`
- URL: `https://memorica-gamma.vercel.app/events/{{1}}`
- Sample dynamic suffix: the slug of an existing test event followed by `/social`.

The button's parameter is separate from the two body parameters. The application sends `<encoded-event-slug>/social` as that suffix. Use the deployment's exact hostname as the fixed prefix; changing `MEMORICA_PUBLIC_URL` does not change an already approved Meta button URL. Meta must approve the actual wording, category, language and components before activation.

## Production environment

Reuse the existing private values for `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and `MEMORICA_PUBLIC_URL`.

After the separate template is approved and sendable, add:

```
WHATSAPP_APPROVAL_TEMPLATE=memorica_guest_access_approved
WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE=en_US
WHATSAPP_APPROVAL_TEMPLATE_APPROVED=true
```

Redeploy after changing environment settings. Until activation, leave `WHATSAPP_APPROVAL_TEMPLATE_APPROVED=false`. Never paste credentials into chat or commit them.

## Queue and delivery behavior

- The approval decision is committed first. Notification preparation runs after that transaction and is best-effort: a database, template/configuration or provider failure cannot roll back Wedding Circle access. The approval API still returns success when preparation fails.
- Only an approved Yes guest meeting the shared strict recipient rules can receive an approval notification: belongs to the event with a canonical guest record, linked to a verified account, RSVP Yes, Wedding Circle access approved, event membership not revoked, valid normalized WhatsApp number matching stored guest/account numbers, explicit event-level consent for that exact number (`Guest.whatsappConsentAt` / `Guest.whatsappConsentPhone`), and not opted out. Phone numbers never prove identity or consent; account-level consent does not substitute. Declining consent does not block RSVP or private access approval.
- Pending and declined requests never create notification records. Changing a decision to decline/revoke cancels `queued` or `waiting_configuration` records, and the delivery path rechecks eligibility before sending.
- Exactly one durable job exists per `(guestId, approvalVersion)`. Repeated or concurrent approval clicks use `skipDuplicates` and never create duplicates; if preparation failed transiently, a later approval click retries once. An explicit remove-access/reapprove action increments the approval version and is a new decision.
- Delivery stays disabled by default (`WHATSAPP_APPROVAL_TEMPLATE_APPROVED` unset/false). Until enabled, records are prepared in `waiting_configuration` and no WhatsApp request is made.
- When enabled, up to two selected recipients are processed during the approval request via `runApprovalNotifications`; the private 15-minute notification schedule (with the Hobby-required 15-minute jitter allowance) drains queued jobs from larger batches or interrupted requests. Keep the worker private; do not add a public HTTP send trigger.
- Jobs recheck access, attendance, canonical account, current number, event consent, recipient opt-out and event timing before sending. Jobs older than seven days or for events already ended by more than a day are cancelled.
- `waiting configuration`, `queued`, `prepared`, `sending`, `accepted`, `sent`, `delivered`, `read`, `failed`, `unconfirmed` and `cancelled` describe messaging, not access. `queued`/`waiting_configuration` mean prepared, not sent. Only delivery reports confirm delivery. An ambiguous send is not automatically repeated.
- Host review shows the current approval version's notification state with "prepared (not sent yet)" wording. The guest dashboard remains the source of access status even if WhatsApp fails. Existing marketing invitation retries stay separate.
- If preparation fails during approval, approval still succeeds and the approved guest shows "Approval notification has not been prepared yet" with a **Retry notification preparation** action. Only the event owner or an authorized co-admin can retry. Retry prepares at most one record for the current `(guestId, approvalVersion)`, rechecks the strict recipient rules, never changes RSVP/access/`approvalVersion`, never recreates or resets an existing/processed record, and **never sends a WhatsApp message** even when delivery is enabled. Outcomes are reported as prepared, already prepared (with the existing status), no longer eligible, or preparation failed. Concurrent retries collapse on the unique key.

See [timeline-notifications.md](./timeline-notifications.md) for the shared eligibility implementation and the separate timeline post intent flow.

## Deployment and local testing

The build applies `202612150001_guest_approval` using the existing shared PostgreSQL migration flow. It adds fields and an outbox table, and preserves access for previously linked Yes guests. Do not reset tables or replace the database URL.

Use the common event invitation URL for two different Google accounts: one host and one guest. A new guest's Yes must remain pending until the host approves it. Check No/Maybe, decline/remove access, and owner/co-admin permissions. For messaging, configure only the approved separate template and use an explicitly authorized test recipient. Development tests use isolated PostgreSQL and simulated sends.

For activation cutoff, current approved template contracts and the timeline worker, see [whatsapp-notification-delivery.md](./whatsapp-notification-delivery.md).
