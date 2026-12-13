# Google sign-in setup

Memorica uses Google's authorization-code flow. Phone and code sign-in endpoints return 410; there is no production dummy-code fallback. Guest phone numbers remain available for invitation delivery, but entering a number does not verify ownership or link an account.

## Google Cloud

1. Create/select the Memorica project at https://console.cloud.google.com/.
2. Open Google Auth Platform. Complete Branding (Memorica, support and contact email), choose External Audience, and add the host's Gmail address as a test user while testing.
3. Under Clients, create an OAuth client of type **Web application**, named **Memorica Web**.
4. Add these exact Authorized redirect URIs:
   - `https://memorica-gamma.vercel.app/api/auth/google/callback`
   - Keep any previous deployment callback only while that website is still used.
   - `http://localhost:3000/api/auth/google/callback`
   - `http://127.0.0.1:3000/api/auth/google/callback`
5. Keep the Client Secret private. The app only requests `openid email profile`; Gmail/mailbox access is not needed.

## Deployment configuration

Set server-only variables in Vercel's Production environment:

```dotenv
GOOGLE_CLIENT_ID=<web client ID>
GOOGLE_CLIENT_SECRET=<private client secret>
GOOGLE_REDIRECT_URI=https://memorica-gamma.vercel.app/api/auth/google/callback
SESSION_SECRET=<existing strong random session secret, at least 32 characters>
DATABASE_URL=<private PostgreSQL connection string>
```

Do not prefix secrets with `NEXT_PUBLIC_`. Preserve an existing strong session secret; rotating it invalidates in-flight Google requests. Redeploy after setting variables. Until credentials are configured, the UI shows an unavailable message rather than offering a dummy login.

For local testing, set the same client ID and secret in ignored `.env` with `GOOGLE_REDIRECT_URI=http://127.0.0.1:3000/api/auth/google/callback` (or the exact localhost origin used). Restart the local server.

## Verification and account continuity

The implementation uses a random state bound to a signed, HttpOnly, SameSite=Lax browser cookie, PKCE S256, a ten-minute flow lifetime, same-origin return paths, verified Google email/sub, timeouts and generic callback errors. It accepts Gmail and managed Workspace accounts, where Google is authoritative for the email address. Login does not grant an organizer role on an existing event. A personal guest invitation link is claimed by the first verified Google account that signs in from it; the same account must be used for later RSVP updates through that link, and hosts can reset the claim from the guest list if the wrong account claimed it.

Existing accounts with the same verified Gmail/Workspace email retain their user record. A different Google subject cannot overwrite an existing Google binding. Phone-only accounts are not silently merged by a typed phone number. Arrange a verified account-linking/owner-transfer procedure before retiring access to their existing events. Accounts and sessions use shared PostgreSQL so login and event requests can reach different Vercel instances without losing their records. Apply the committed migrations before serving traffic. Temporary SQLite records are not automatically imported. See `docs/postgresql-deployment.md`.

Test Google sign-in with a real configured client before deployment. Test cancelled consent, a second account, host event access, logout, and a phone-only legacy account. No live Google account is exercised by the mocked automated tests.

References: https://developers.google.com/identity/protocols/oauth2/web-server and https://developers.google.com/identity/openid-connect/openid-connect
