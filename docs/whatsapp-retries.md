# Automatic invitation retries

An organizer's Send Invitation confirmation now includes an enabled-by-default,
editable checkbox authorizing up to three automatic retries after confirmed Meta
131049 failures. The original guest permission checkbox remains mandatory.
Only a confirmed 131049 failure is automatically retried, at least 24 elapsed
hours after that failure; each subsequent failure starts another 24-hour wait.
Three automatic retries are allowed in addition to the initial authorized send.

Existing records remain opted out. A verified event manager can use **Enable
24-hour automatic retries** on an old 131049 failure, or select failed guests
and use Send Invitation with the automatic-retry checkbox enabled. During a
recipient cooldown this queues the existing intent instead of sending early.
No migration automatically sends or enrolls historical invitations.

## Host controls and behavior

- Each scheduled entry shows its next eligible attempt time in the host device's
  timezone, the retries used out of three, and **Cancel automatic retry**.
- Cancellation stops future attempts. A request already dispatched cannot be
  recalled. There is no automatic resend of Accepted, Sent or Unconfirmed sends.
- A confirmed Delivered/Read report cancels further retries, including when the
  report belongs to an earlier retained attempt of the same invitation.
- Retries stop if the guest responds/opens the invitation, their number changes,
  the authorizing organizer loses verified management access, the selected card
  is removed, sender/template configuration changes, or the ceremony/event ends.
- Setup/billing/authentication errors, unknown results and other failure codes
  require review; they do not enter the 131049 automatic retry loop.
- Recipient cooldowns and opt-outs apply across events for the configured sender.
  A new event can queue its initial invitation until an existing recipient wait
  ends; this is labeled Queued, never fabricated as a Meta failure.
- Per-recipient locks serialize reservations. Each dispatch commits an attempt
  record and unique callback token before contacting Meta. Worker duplication
  cannot claim the same attempt twice. A crashed/unconfirmed dispatch goes to
  review rather than being automatically replayed.

## Deployment and scheduling

The versioned additive PostgreSQL migration creates attempt history, recipient
state and indexed retry eligibility fields. No browser timers or instance-local
memory are used. Existing callback signature checks remain unchanged.

`vercel.json` declares the **whatsapp-invitation-retries** Vercel Schedule:

- Every 15 minutes, with a 15-minute jitter window supported on Hobby.
- Private function identifier: `api/internal/whatsapp-retries`.
- Source: `src/app/api/internal/whatsapp-retries/route.ts`.
- The function has ONLY `schedule/v1beta`, never an HTTP/path trigger. It requires
  no `CRON_SECRET` or new Meta credentials. Verify it is private after deploying.
- Middleware explicitly returns 404 for public requests to the worker's path;
  the private schedule invokes its function directly without HTTP middleware.
- The handler only dispatches in `VERCEL_ENV=production`. Preview and local builds
  cannot send scheduled invitations. Static schedules may appear in other
  environments, but those invocations are no-ops.
- A run checks at most 100 due rows with four concurrent workers and a 180-second
  processing budget inside a 240-second function. Unclaimed due rows remain for
  the next invocation. Retry time is eligibility, not an exact-second guarantee.
- Vercel Schedules is beta. Confirm the Production schedule exists and records
  successful executions in the Vercel dashboard after rollout. If registration
  fails, do not replace it with an unsecured public route.

## Validation

With `TEST_DATABASE_URL` set to an isolated PostgreSQL database:

```sh
node tests/whatsapp-retries.cjs
node tests/whatsapp-delivery.cjs
node tests/whatsapp-organizers.cjs
node tests/whatsapp.cjs
npx tsc --noEmit
npm run build
```

The retry integration test advances a synthetic clock through multiple days and
mocks every Meta transport call. It covers 24-hour boundaries, caps, concurrency,
cross-event recipient state, per-attempt callbacks, RBAC, cancellation, opt-out,
RSVP/delivery stops, ambiguous results, changed configuration/phones and cutoff.

The implementation does not guarantee Meta will deliver a retried marketing
template. Keep Accepted distinct from confirmed Delivered/Read in all displays.
