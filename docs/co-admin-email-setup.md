# Co-admin email invitations

The event owner enters a co-admin’s Google account email in **Co-admins**. Memorica emails an acceptance link. Signing in alone does not grant access: the invited person must explicitly accept while signed in with that exact verified Google email.

New guests show who added them. **Guests & Invitations** defaults to All organizers and Remaining. The organizer filter applies to the rows, counts and selection. Earlier records are labelled as added before organizer tracking; the migration does not guess their creator. A co-admin can manage the shared guest list and send invitations for the event, using the existing consent and duplicate-send checks.

## Activate Gmail sending (no custom domain required)

For a small number of co-admin invitations, use the dedicated Gmail account chosen by the owner.

1. Sign into that sender account and enable **2-Step Verification** in [Google Account Security](https://myaccount.google.com/security).
2. Open [App Passwords](https://myaccount.google.com/apppasswords), create one named **Memorica**, and copy its 16-character password privately. Use this dedicated App Password, not the regular Google account password. Accounts with Advanced Protection or certain 2-Step settings may not offer App Passwords. See [Google’s guide](https://support.google.com/accounts/answer/185833?hl=en).
3. Put these server variables in the correct Memorica Vercel project’s **Production** environment, then redeploy:

```dotenv
EMAIL_PROVIDER="gmail"
GMAIL_USER="your-sender@gmail.com"
GMAIL_APP_PASSWORD="your_private_16_character_app_password"
MEMORICA_PUBLIC_URL="https://memorica-gamma.vercel.app"
```

For local testing, save them in the ignored `.env.local` file and restart the app. Keep this file private. Never paste passwords into chat or Git. Google sign-in credentials are separate from Gmail sending credentials. No Google login scopes or WhatsApp settings need to change.

Gmail sends as `Memorica <the configured Gmail address>`. The application uses encrypted SMTP to Gmail, with timeouts and private-error handling. It does not use `EMAIL_FROM` to impersonate another sender.

`scripts/verify-gmail.cjs` verifies the private local Gmail connection **without sending an email**. Run it with Node after saving the App Password. It prints only success or a sanitized error.

Gmail has daily sending and anti-abuse limits; this setup is intended for occasional organizer invitations, not bulk guest email campaigns. [Google’s sending-limit guide](https://support.google.com/mail/answer/22839?hl=en). A Gmail password change revokes existing App Passwords; update the private app setting if that happens.

## Optional: Resend with a verified domain

Resend remains available if a dedicated transactional sending domain is added later.

1. Create an account at [Resend](https://resend.com/signup).
2. Add and verify a domain/subdomain you own under [Domains](https://resend.com/domains). Copy the DNS records into your domain provider. Shared `gmail.com` and `vercel.app` addresses cannot be used as a verified Resend sending domain. See [Resend’s domain guide](https://resend.com/docs/dashboard/domains/introduction).
3. Create a private **Sending access** API key restricted to the domain. [API key management](https://resend.com/docs/dashboard/api-keys/introduction).
4. Configure `EMAIL_PROVIDER="resend"`, `RESEND_API_KEY`, `EMAIL_FROM="Memorica <invites@your-verified-domain>"` and the same `MEMORICA_PUBLIC_URL`. Redeploy.

Turn off click tracking on the invitation sending domain to keep acceptance links unmodified. Without domain verification, Resend’s `onboarding@resend.dev` sender can email only the Resend account’s own address, not arbitrary family members. [Test-domain restrictions](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

## Verify after setup

- Save/send one co-admin invitation to a Google email you control; check inbox and spam.
- Open its acceptance link and sign in with that same Google email, then choose **Accept co-admin invitation**.
- Add a test guest as that co-admin. On the owner’s Guests & Invitations tab, check the Added by organizer filter and the attribution on the guest.
- Email acceptance by the provider does not prove inbox delivery. If setup is missing or a request fails, the invite stays pending and no access is granted. The owner can send a new acceptance email after fixing the setup.

## Security and persistence

- Only an event owner can create, resend, revoke or remove co-admin access.
- Links contain random 256-bit tokens; PostgreSQL stores only their SHA-256 hashes. Links expire after seven days. Tokens use URL fragments and are posted in request bodies, rather than being placed in page requests or referrers.
- A tab-local session-storage entry preserves the link across Google sign-in. It is cleared on acceptance. The token alone cannot grant access without the matching verified Google account.
- Acceptance and membership creation run in one transaction. Reopening an accepted link never restores revoked access. A resend rotates the token and invalidates the previous link.
- Email requests time out and do not expose provider error bodies. Resend requests also use provider idempotency keys; Gmail SMTP has no equivalent provider guarantee. Resends have a one-minute cooldown; event-level email rate limits also apply.
- Existing accepted memberships remain valid. Legacy close-family/role-invite behavior is preserved; new email co-admin invites are excluded from automatic contact matching.
- Apply the committed PostgreSQL migration. It adds nullable guest attribution and new invitation fields without deleting existing records. The initial schema snapshot preserves guarded adoption of databases created using the old manual SQL before subsequent migrations run.
