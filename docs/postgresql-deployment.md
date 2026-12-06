# PostgreSQL deployment

Memorica now uses PostgreSQL for development and production. The previous SQLite
file in a Vercel function's `/tmp` directory is no longer opened or bundled.
Changing a connection string alone cannot switch a generated SQLite Prisma client
to PostgreSQL; deploy this schema and regenerate the client too.

## New Vercel project

1. Set `DATABASE_URL` to the PostgreSQL connection in the **Production** environment.
   Keep the URL/password private. Do not use a `file:` URL.
2. If the runtime URL uses a connection pooler, set a direct PostgreSQL connection
   for migration commands using `DIRECT_URL`, `DATABASE_URL_UNPOOLED`, or
   `POSTGRES_URL_NON_POOLING` (in that priority order). It must point to the same
   database/schema as `DATABASE_URL`. Runtime continues to use `DATABASE_URL`.
3. The committed `vercel.json` selects **`npm run build`** as Vercel's Build
   Command, overriding a dashboard command that runs only `next build` and
   would skip client generation and database migrations.
4. Deploy the updated repository. The build applies
   `prisma/migrations/20261202000000_initial_postgresql` with `prisma migrate deploy`
   before Next.js builds. It also verifies the schema through the application's
   `DATABASE_URL`, catching a migration connection that points at a different
   database or schema. Failed verification fails deployment.
5. Confirm the migration is applied in the build log, then retry Google sign-in.
   The first successful login creates the Google-linked user and hashed session
   in PostgreSQL. Repeat logins reuse that user ID.

The initial migration creates the current tables, indexes and foreign keys; it
does not reset or drop any existing table. Re-running it is safe after Prisma
records the completed migration. If the initial SQL was executed manually, the
build handles Prisma's P3005 by checking the committed initial schema snapshot. Later versioned migrations run only after the initial schema is verified and baselined.
If the schema is incomplete, it permits only missing-table, index, and foreign-key
statements that exactly match the committed initial migration. Those additions
run together in a PostgreSQL transaction. Duplicate values or orphan records
cause a rollback; no rows are deleted to force constraints through. Column edits,
removed objects, unexpected statements and other differences require manual review.
Only after a fresh comparison reports no differences does the build record the
initial migration as applied. It then verifies the runtime connection too.

## Existing SQLite data

This creates the schema for a new PostgreSQL database. It does **not** transfer
previous users, events, guests, invitation send records or uploaded assets.
Keep any available old database/export intact and perform a separate verified
import if those records are needed. Local `prisma/dev.db` is not changed.

PostgreSQL is authoritative: browser backup cookies no longer recreate users or
events, and a revoked database session cannot recreate itself from a signed
cookie. Existing sessions work only if their session/user rows are retained.
Users on a new empty database must sign in again. Update WhatsApp host allowlists
with the IDs from the intended database when accounts are newly created.

## Local setup and tests

Configure a local/development PostgreSQL `DATABASE_URL` in ignored `.env` and run:

```sh
npm run db:migrate
npm run dev
```

The integration tests require a separate PostgreSQL test database:

```sh
export TEST_DATABASE_URL='postgresql://test_user:test_password@127.0.0.1:5432/memorica_test'
node tests/postgresql.cjs
node tests/migration-deploy.cjs
node tests/memorica-platform.cjs
node tests/media-upload.cjs
```

Tests apply real migrations in unique `memorica_test_*` schemas and remove only
those schemas. They never use the application's `DATABASE_URL`. Google responses
are mocked; the login test performs actual PostgreSQL user/session writes and
checks migration re-runs, account reuse, sessions and event ownership across independent server connections, shared revocation and expiry.

## Google sign-in readiness

`GET /api/auth/config` reports only whether Google sign-in is configured for the
request origin and does not access the database. The sign-in UI keeps unknown,
configured, and unconfigured states separate. Account-loading failures show a
retry message and cannot turn configured Google sign-in into a setup warning.
`node tests/auth-status.cjs` covers these failures and the rendered sign-in states.
