# Wedding Circle approval notifications

Guest approval works without these messaging settings. Keep approval messaging disabled until Meta approves the exact contract below. This uses the existing business sender, access token, HTTPS deployment and signed `messages` webhook; no new per-host credentials are needed.

## Separate Meta template

Submitted `memorica_guest_access_approved` in English (US) on 15 December 2026 under Utility. Meta shows **In review**. Template ID: `1735312604682126`. The existing invitation and RSVP templates were not changed. Keep sending disabled until its approval and category are confirmed.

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

- Only an approved Yes guest with event-specific WhatsApp consent can receive an approval notification. Declining consent does not block RSVP or private access approval.
- Exactly one durable job is recorded per approval version. Repeated approval clicks do not produce another job. An explicit remove-access/reapprove action is a new decision.
- Up to two selected recipients are processed during the approval request. The existing private 15-minute messaging recovery schedule processes queued jobs from larger batches or interrupted requests. Keep the worker private; do not add a public HTTP send trigger.
- Jobs recheck access, attendance, canonical account, current number, event consent, recipient opt-out and event timing before sending. Jobs older than seven days or for events already ended by more than a day are cancelled.
- `waiting configuration`, `queued`, `accepted`, `sent`, `delivered`, `read`, `failed`, `unconfirmed` and `cancelled` describe messaging, not access. Only delivery reports confirm delivery. An ambiguous send is not automatically repeated.
- Host review shows the latest notification state. The guest dashboard remains the source of access status even if WhatsApp fails. Existing marketing invitation retries stay separate.

## Deployment and local testing

The build applies `202612150001_guest_approval` using the existing shared PostgreSQL migration flow. It adds fields and an outbox table, and preserves access for previously linked Yes guests. Do not reset tables or replace the database URL.

Use the common event invitation URL for two different Google accounts: one host and one guest. A new guest's Yes must remain pending until the host approves it. Check No/Maybe, decline/remove access, and owner/co-admin permissions. For messaging, configure only the approved separate template and use an explicitly authorized test recipient. Development tests use isolated PostgreSQL and simulated sends.
