# Limited iPhone contact-card pilot

This is a review-only test, not the guest-import feature. It adds no Guest records,
sends no messages, downloads no attachments and changes no invitation templates.

The private `/host/weddings/[id]/whatsapp-contact-test` page is restricted to the
existing pilot event (`CONTACT_TEST_EVENT_ID`) and its verified Google owner.
There is deliberately no button in the normal guest-management journey yet.

## Real-device test

1. Open the private page while signed in as the pilot event's owner.
2. Enter the WhatsApp number used on the iPhone and create a test link.
3. On the iPhone, open the WhatsApp link and send the prefilled code to Memorica.
4. Wait for the page to confirm the iPhone is connected for this test.
5. In that same WhatsApp chat use **+ → Contact**, select two sample contacts,
   keep only their names/mobile numbers, then send.
6. Return to the page and check that both names and numbers match. Try another
   card containing the same number to confirm it is skipped as a duplicate.
7. Use **Finish test & delete received contacts** to remove all staged records.

Passing synthetic tests is not evidence of a successful real iPhone test. Record
the actual result only after the user sends the code/cards from their device.

## Boundaries

- Existing exact-body HMAC signature verification runs before the receiver.
- The configured Phone Number ID, optional configured WABA, pilot event, owner,
  expected sender, one-use random code and message timestamps constrain reception.
- The expected sender is stored as a keyed hash; the code as a SHA-256 hash.
- Only `messages[].contacts` is parsed. The sender profile in `value.contacts`
  is not a shared contact card and is never imported.
- Store only contact names (100 characters) and validated E.164 numbers; no raw
  payloads, emails, birthdays, addresses, media IDs, sender profiles or analytics.
- Indian local numbers use +91; international contacts should contain their
  country code. Multiple valid numbers in a card are shown separately for review.
- One active session per owner/sender; at most five staged numbers and ten
  receipt records; twenty-minute lifetime. Expired sessions cannot receive/read
  contacts and are deleted on the next test/status/incoming-message request.
  There is no background deletion scheduler in this pilot. Explicit Finish
  deletes immediately, cascading to contacts and receipt records.
- Row locks and unique message IDs prevent duplicate processing and cap races.
  A contact callback arriving ahead of the code gets a retry response; no
  contacts are retained before linking.
- If Meta hides the sender's phone, this phone-specific pilot will not link it.
  Documents/VCF files are reported as unsupported rather than downloaded.
- No marketing permission or recipient delivery-limit workaround is involved.

The native Vercel deployment applies the additive Prisma migration. Existing
WhatsApp webhook secrets/settings are reused. No new credentials are required.

## Verification

Use `TEST_DATABASE_URL` pointing to an isolated PostgreSQL database:

```sh
node tests/whatsapp-contact-test.cjs
node tests/whatsapp-delivery.cjs
node tests/whatsapp.cjs
npx tsc --noEmit
npm run build
```

The build must use an isolated database and synthetic settings when testing.
Never post real webhook payloads, tokens or contact cards into source control.
