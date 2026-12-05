> Historical setup only: shared PostgreSQL was restored on December 5, 2026 to fix cross-instance session/event loss. This SQLite build is no longer active. See [PostgreSQL deployment](postgresql-deployment.md).

# Temporary SQLite deployment

At the owner's request, the December 2 PostgreSQL switch was reverted on
December 5, 2026. Prisma remains the database client, as in the November 21 version.
Google sign-in, opaque database sessions and the newer sign-in readiness/error UI
remain in place. Phone/dummy-code login and browser-cookie account resurrection
are not re-enabled.

## Build and runtime

`npm run build` generates Prisma, creates a fresh empty `prisma/runtime.db` with
all 21 tables using the SQLite schema, and builds Next.js. The generated database
is ignored by Git and bundled explicitly. Local `prisma/dev.db` is never copied
into the deployment. No PostgreSQL database is connected, changed or deleted.

On Vercel, the app copies the template to `/tmp/memorica-runtime.db` if that file
does not exist. Existing instance data is preserved. A missing template causes an
explicit failure instead of opening an empty, table-less database.
Old PostgreSQL `DATABASE_URL`/direct-connection settings are ignored on Vercel;
they can be removed separately from project settings. Google credentials remain
required. Local development uses `DATABASE_URL="file:./dev.db"` and `npm run db:push`.

## Limitations

Vercel temporary storage is not a shared persistent database. Users, sessions,
events, guests, files and WhatsApp send records can disappear on a cold start or
deployment, and different function instances can see different records. Sign-in
can consequently be lost between requests. The prior cookie restoration workaround
is not restored: revoked sessions cannot recreate themselves from browser data.
This rollback does not import any PostgreSQL records.

The PostgreSQL initial migration SQL is retained under
`docs/archive/postgresql-migrations/`; it is not run by the SQLite build.

## Verification

`node tests/sqlite-bootstrap.cjs` checks template creation, all tables, clean data,
leftover PostgreSQL settings, preservation of existing instance data and missing
template errors. `node tests/sqlite.cjs` checks Google account/session writes using
mock Google responses, schema reapplication, account continuity, logout and expiry
inside one isolated SQLite database. Platform, media, Google and WhatsApp tests
remain available.
