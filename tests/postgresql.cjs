const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { migrationDatabaseUrl } = require("../scripts/migrate-deploy.cjs");
const { testDatabase } = require("./helpers/database.cjs");

const runtimeUrl = "postgresql://test:private@localhost/memorica";
assert.equal(migrationDatabaseUrl({ DATABASE_URL: runtimeUrl }), runtimeUrl);
for (const key of ["DIRECT_URL", "DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING"]) {
  assert.equal(migrationDatabaseUrl({ DATABASE_URL: runtimeUrl, [key]: `${runtimeUrl}_direct` }), `${runtimeUrl}_direct`);
}
for (const env of [{}, { DATABASE_URL: "file:./dev.db" }, { DATABASE_URL: runtimeUrl, DIRECT_URL: "file:./dev.db" }]) {
  assert.throws(() => migrationDatabaseUrl(env), /PostgreSQL/);
}

const database = testDatabase("login");
const cache = new Map();
let sessionCookie;
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} };
  cache.set(file, mod);
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  new Function("require", "module", "exports", code)(name => {
    if (name === "next/headers") return { cookies: () => ({ get: () => sessionCookie ? { value: sessionCookie } : undefined }) };
    if (name.startsWith("@/")) return load(path.resolve("src", `${name.slice(2)}.ts`));
    if (name.startsWith(".")) return load(path.resolve(path.dirname(file), `${name}.ts`));
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  const { prisma } = load("src/lib/prisma.ts");
  const auth = load("src/lib/auth.ts");
  const google = load("src/lib/google-oauth.ts");
  Object.assign(process.env, {
    SESSION_SECRET: "isolated-postgres-login-test-secret-at-least-32-characters",
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "test-only",
  });
  delete process.env.GOOGLE_REDIRECT_URI;
  const originalFetch = global.fetch;
  let secondInstance;
  try {
    // Exercise the actual PostgreSQL user/session writes in the OAuth callback.
    const flow = google.newGoogleFlow("/", "");
    global.fetch = async url => new Response(JSON.stringify(String(url).includes("/token")
      ? { access_token: "mock-google-token" }
      : { sub: "postgres-google-test", email: "postgres-login-test@gmail.com", email_verified: true, name: "Test Host" }));
    const callback = load("src/lib/routes/auth/google/callback/route.ts");
    const request = () => new NextRequest(`https://memorica.example/api/auth/google/callback?code=test&state=${flow.flow.state}`, {
      headers: { Cookie: `${google.GOOGLE_FLOW_COOKIE}=${flow.cookie}` },
    });
    const response = await callback.GET(request());
    assert.equal(response.headers.get("location"), "https://memorica.example/");
    sessionCookie = response.cookies.get(auth.SESSION_COOKIE_NAME)?.value;
    assert(sessionCookie);
    assert(!sessionCookie.includes("."), "New sessions are opaque, not user-data backups");
    const user = await auth.getAuthenticatedUserFromCookies();
    assert.equal(user.email, "postgres-login-test@gmail.com");
    const stored = await prisma.session.findFirst();
    assert.equal(stored.tokenHash, auth.hashToken(sessionCookie));
    assert.notEqual(stored.tokenHash, sessionCookie);

    // A different server connection must see the same login and newly created event.
    const { createWedding } = load("src/lib/db.ts");
    const wedding = await createWedding({ownerUserId:user.id,eventType:"Wedding",eventTitle:"Shared database regression",date:"2026-12-20",endDate:"2026-12-20",venue:"Synthetic test venue"});
    const { PrismaClient } = require("@prisma/client");
    secondInstance = new PrismaClient({datasources:{db:{url:process.env.DATABASE_URL}}});
    const sharedSession = await secondInstance.session.findUnique({where:{tokenHash:auth.hashToken(sessionCookie)},include:{user:true}});
    assert.equal(sharedSession.user.id,user.id);
    assert.equal((await secondInstance.wedding.findUnique({where:{id:wedding.id}})).ownerUserId,user.id);
    assert(await secondInstance.eventMembership.findUnique({where:{weddingId_userId:{weddingId:wedding.id,userId:user.id}}}));


    // Reapplying deployment migrations must preserve existing accounts and sessions.
    database.setup();
    assert.equal((await auth.getAuthenticatedUserFromCookies()).id, user.id);
    await callback.GET(request());
    assert.equal(await prisma.user.count(), 1, "Repeat verified Google login retains the account");
    await auth.revokeCurrentSession();
    assert.equal(await auth.getAuthenticatedUserFromCookies(), null, "Revoked sessions cannot recreate themselves");
    assert.equal(await secondInstance.session.findUnique({where:{tokenHash:auth.hashToken(sessionCookie)}}),null,"Logout is shared across server connections");
    const expired = await auth.createDatabaseSession(user.id);
    sessionCookie = expired.rawToken;
    await prisma.session.updateMany({ where: { tokenHash: auth.hashToken(sessionCookie) }, data: { expiresAt: new Date(0) } });
    assert.equal(await auth.getAuthenticatedUserFromCookies(), null);
    assert.equal(await prisma.session.count({ where: { tokenHash: auth.hashToken(sessionCookie) } }), 0);
    console.log("PASS: PostgreSQL migrations, real Google account/session writes with mocked Google responses, migration re-run, stable account, cross-instance session/event access, shared logout and expiry.");
  } finally {
    global.fetch = originalFetch;
    await secondInstance?.$disconnect();
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
