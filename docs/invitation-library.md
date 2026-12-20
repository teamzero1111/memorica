# Invitation library and compact host setup

Owners and current co-admins manage private invitation names through `GET /api/weddings/[id]/invitations` and the existing event PATCH endpoint. The library response uses private/no-store caching. Guest payloads contain only public event/ceremony titles and selected media, never private card names.

`202612170001_invitation_library` adds InvitationCard and indexes/foreign keys. Existing event setup JSON, guest records and notification history are not rewritten or deleted by the migration. Deploy through the existing migration runner; no database push/reset or new credentials are required. Production has not been migrated during local development.

Legacy cards are derived without writes until an organizer saves. Virtual IDs such as overall must become globally unique row IDs. The historical overall and ceremony URLs resolve the current target default; each library card has a separate stable URL so changing the default does not retarget a card’s own link. Replacing its file retains that identity. A default can be removed only with a replacement or explicit clearing; ceremony fallback remains the overall card. Only media owned by the same event can be attached. Library reads do not publish draft/unattached media.

Private names, file and association editing, replacement, copy and removal use compact tile actions. Copying a guest link is disabled while edits are unsaved. Upload progress disables Save/Preview to avoid incomplete saves. Format help is touch/keyboard accessible. Images/PDFs remain at 20 MB; MP4/WebM at 4 MB. No storage or notification transport changes are introduced.

The bottom Preview invitation action follows photos and ceremony choices. It uses current form data in the existing isolated preview frame; no save, guest analytics, RSVP or messaging side effects. Internal names are excluded. PDF scrolling, video controls, wax-seal reveal and photo carousel remain shared with guest viewing. Preview closes back to its invoking control.

Photo envelopes use the first couple photo as the cover. Additional uploaded cards can still be associated with the event or ceremonies. The cover is changed by editing couple photos; choose Upload mode to use an uploaded overall default.

Local verification includes invitation-library, post-pinning, public-invitation-access, invitation-preview, photo-invitation, media-upload, guest RSVP/approvals, delivery/organizer/retry tests, host-experience and immediate notification dispatch. All messaging is simulated; isolated PostgreSQL schemas are created and dropped for tests. Mobile checks use synthetic hosts, contacts and media at 360/390px and desktop.

## Floral Wedding template

Wedding hosts can open **Create from template** in Invitation cards. The versioned Floral Wedding design uses the setup names, dates, venue and either the full schedule or one selected ceremony. Hosts can reuse a couple photo or choose a file for the card. The guided flow pre-fills saved parents’ names and offers optional family and birthplace slides. Hosts can review the saved venue and schedule, and add a full address to the closing RSVP slide. Edits made in the guide apply to the generated card. The video is composed in the browser and only the rendered invitation is uploaded.

The storyboard assets in `public/invitation-templates/floral-wedding-v2` are reusable artwork from the original floral wedding invitation, with the personal text and QR removed. The sequence uses the Ganpati opening, a couple portrait with stacked names, optional illustrated birthplaces, the banana-leaf family introduction, ceremony artwork, and a garden closing with the venue and RSVP code. A general Wedding chapter can show Varmala, Agni Pooja and Saat Phere as a sequence under the same scheduled time. Named rituals use their matching illustration. The export has no soundtrack.

Previewing creates no upload or card record. The exported video uses the existing invitation media limits and is added to the current card draft. Saving the invitation activates its per-card RSVP link, which is also embedded in the final scene’s QR code. Each generated file is a snapshot. If a date or venue changes, generate a new invitation and share its updated link. Guest links and uploads use the existing library and media access rules.
