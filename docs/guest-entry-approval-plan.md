# Common invitation links and Wedding Circle approval

Implemented on 15 December 2026 in the `teamzero1111/memorica` worktree. The user authorized release to main on the same date; deployment uses the existing production workflow.

## Current journey

1. A host copies one common invitation link or opens their own WhatsApp to share it in chats or groups. Opening WhatsApp does not count as delivery.
2. A guest views the invitation without signing in. Google sign-in and a valid self-declared communication number are required to submit an RSVP; the number is not proof of identity.
3. Guests explicitly confirm Yes, No or Maybe. Only Yes asks for an arrival date or an initially unchecked confirm-later choice. The optional WhatsApp permission is specific to this event and initially unchecked for a new guest.
4. A new Yes records one joining request per event/account. The RSVP is saved even while access is pending. No/Maybe retain the invitation and do not request private access.
5. Owners and active co-admins review Joining requests, individually or in selections of up to 100. They can approve, decline or remove access. Duplicate phone numbers are flagged for review; they never grant access automatically.
6. Approved Yes guests enter Wedding Circle, the existing event feed. Pending, declined, revoked, No and Maybe guests cannot read private feeds, updates or shared media. The dashboard shows RSVP and access separately, refreshes pending access, and remains usable while waiting.

Contact-import matching, recognized-contact suggestions, automatic email/phone approval and the parked iPhone WhatsApp import experiment are excluded. Existing standalone guest import and personal invitation links remain available. This release does not add per-ceremony access rules or a request-pause switch.

Changing Yes to No/Maybe immediately removes private access and makes unsent approval notifications ineligible. A prior approval survives a temporary attendance change; an explicit decline/revocation cannot be undone through RSVP changes or sign-in. Owners and co-admins retain their permissions. The migration preserves previously linked Yes guests without sending a new approval message.

## Approval notification dependency

The separate approval outbox, signed delivery reports, configuration gate and private recovery worker are implemented. Approval never depends on WhatsApp availability or the guest opting in. Notifications remain disabled until the exact separate template is approved and configured.

Meta's template list checked on 15 December 2026 showed `memorica_wedding_rsvp_confirmation` active under Utility, with quality pending. It confirms a recorded RSVP and is not an access-approval template. Existing wedding invitation templates remain Marketing. None was edited or repurposed.

Proposed new template: `memorica_guest_access_approved`, English (US), submitted for Utility review with:

> You’re in, {{1}}! 🎉
>
> Your request to join {{2}} on Memorica has been approved.

Button: **Open Wedding Circle**. See [the configuration contract](guest-approvals-setup.md) before activation. Submitted separately in Meta on 15 December 2026 as `memorica_guest_access_approved`, English (US), template ID `1735312604682126`. The template list showed Utility / **In review** and confirmed successful submission. Sending remains disabled. Meta determines its final category and approval; no guaranteed delivery rate is assumed.

## Validation and release

Isolated PostgreSQL integration tests cover concurrent RSVP requests, owner/co-admin decisions, duplicate approval protection, private media/access checks, revocation, attendance changes, phone and consent changes, provider configuration and simulated delivery reports. Existing RSVP, guest claim, co-admin, event platform, delivery and retry tests pass. TypeScript and a production build pass; the existing optional assistant dependency warning remains.

Browser checks with synthetic local accounts verified common-link RSVP, pending dashboard status, host batch approval, approved dashboard navigation and Wedding Circle access, including a 390px mobile layout with no horizontal overflow. No real WhatsApp messages or emails were sent.

Production requires the included additive PostgreSQL migration; do not reset the database or switch providers. Verify the production workflow after pushing main. Keep the parked iPhone experiment out of this release. New template sends remain disabled until approval and explicit configuration.
