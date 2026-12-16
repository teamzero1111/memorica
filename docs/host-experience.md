# Host experience: delivery status, guest roster and mobile layout

Announcement cards show organizer-only WhatsApp counts. Read counts as Delivered; Accepted/Sent stay delivery-pending. Unknown, Unconfirmed, Failed and Not sent are distinct. View delivery opens a keyboard-accessible native dialog with name, masked last four digits, sanitized error and timestamp. Recipient details paginate in groups of 50. Recent in-view active posts refresh every 10 seconds while the tab is visible; older or completed records refresh manually. Reads never retry messages.

`GET /api/weddings/[id]/posts/[postId]/notifications` enforces owner/current co-admin access and event/post/recipient scope. Guest feed responses omit notification summaries. Responses use private, no-store caching. Historical announcement rows without postId are matched through the source update.

`GET /api/weddings/[id]/roster` is organizer-only. It uses canonical account-linked RSVP records, excludes organizers' attendee duplicates and retains unlinked historical contacts. All/search/organizer/RSVP/access filters change only presentation. Approve/decline/remove and missing-notification preparation call the existing authorized approvals endpoint. No manual entry, imports or direct bulk invitation sending is added. Approval-message status is labelled separately from legacy invitation status. No new migration or credentials are required.

Mobile dashboards use compact event-category tiles and a short greeting; event headers show a one-row response summary. Zero-count joining-request notices are hidden; active requests lead into Guests. The floating Assistant is hidden on phones, with entry points in More and the account menu; desktop access stays available.

Verification: `tests/host-experience.cjs` covers status accounting, canonical guests, co-admin/guest/revoked-role authorization, masked pagination, cross-event guards, feed privacy and read-only behavior. Existing approval, WhatsApp transport/delivery and post-focus checks remain required. UI checks use disposable local host/guest sessions with sending disabled, at phone and desktop widths.
