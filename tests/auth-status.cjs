const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest } = require("next/server");

function load(file, mocks = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function("require", "module", "exports", code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src", name.slice(2) + ".ts"), mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(file), name + ".ts"), mocks);
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  const { loadAuthStatus } = load("src/lib/auth-status.ts");
  const emptySession = { user: null, hostedWeddings: [], invitedWeddings: [], googleOAuthConfigured: true };
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  const errorText = "We couldn’t load your account. Please try again.";
  let status = await loadAuthStatus(async url => url.endsWith("/config")
    ? json({ googleOAuthConfigured: true }) : json({ error: "database failure must stay private" }, 503));
  assert.equal(status.googleOAuthConfigured, true);
  assert.equal(status.session, null);
  assert.equal(status.sessionFailed, true);
  assert(!JSON.stringify(status).includes("database failure"));

  status = await loadAuthStatus(async url => url.endsWith("/config") ? json({}, 500) : json(emptySession));
  assert.equal(status.googleOAuthConfigured, true, "A healthy session can supply readiness if the separate check fails");
  assert.equal(status.sessionFailed, false);
  status = await loadAuthStatus(async () => { throw new Error("offline"); });
  assert.equal(status.googleOAuthConfigured, null, "Unknown readiness must not become missing configuration");
  status = await loadAuthStatus(async url => url.endsWith("/config") ? json({ googleOAuthConfigured: false }) : json(emptySession));
  assert.equal(status.googleOAuthConfigured, false);

  status = await loadAuthStatus(async url => {
    if (url.endsWith("/config")) return json({ googleOAuthConfigured: true });
    if (url.endsWith("identityOnly=1")) return json({ ...emptySession, user: { id: "verified" }, dashboardUnavailable: true });
    return json({}, 503);
  });
  assert.equal(status.session.user.id, "verified");
  assert.equal(status.session.dashboardUnavailable, true);

  const recheckPaths = [];
  status = await loadAuthStatus(async url => {
    recheckPaths.push(url);
    return url.endsWith("/config") ? json({ googleOAuthConfigured: true }) :
      json({ ...emptySession, user: { id: "verified" }, dashboardUnavailable: true });
  }, true);
  assert.equal(status.session.user.id, "verified");
  assert.deepEqual(recheckPaths, ["/api/auth/config", "/api/auth/session?identityOnly=1"]);

  const { GoogleSignIn } = load("src/components/auth/GoogleSignIn.tsx");
  const markup = props => renderToStaticMarkup(React.createElement(GoogleSignIn, {
    loading: false, accountError: "", href: "/api/auth/google", onRetry() {}, ...props,
  }));
  let html = markup({ configured: true, accountError: errorText });
  assert(html.includes("Continue with Google"));
  assert(html.includes("Try again"));
  assert(!html.includes("being set up"));
  html = markup({ configured: null, loading: true });
  assert(html.includes("Checking sign-in"));
  assert(!html.includes("being set up"));
  html = markup({ configured: null });
  assert(html.includes("Try again"));
  assert(!html.includes("being set up"));
  assert(markup({ configured: false }).includes("being set up"));

  Object.assign(process.env, { GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "test-only", SESSION_SECRET: "test-status-secret-with-at-least-32-characters" });
  delete process.env.GOOGLE_REDIRECT_URI;
  const config = load("src/lib/routes/auth/config/route.ts");
  let response = await config.GET(new NextRequest("https://memorica.example/api/auth/config"));
  assert.deepEqual(await response.json(), { googleOAuthConfigured: true });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  process.env.GOOGLE_REDIRECT_URI = "https://wrong.example/api/auth/google/callback";
  response = await config.GET(new NextRequest("https://memorica.example/api/auth/config"));
  assert.deepEqual(await response.json(), { googleOAuthConfigured: false });
  delete process.env.GOOGLE_REDIRECT_URI;

  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    const session = load("src/lib/routes/auth/session/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => { throw Object.assign(new Error("private connection password"), { code: "P2021" }); } },
      "@/lib/db": {}, "@/lib/prisma": {},
    });
    response = await session.GET(new NextRequest("https://memorica.example/api/auth/session"));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, errorText);
    assert(JSON.stringify(logged).includes("P2021"));
    assert(!JSON.stringify(logged).includes("private connection password"));

    const degraded = load("src/lib/routes/auth/session/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => ({ id: "verified", sessionStartedAt: "test" }) },
      "@/lib/db": {}, "@/lib/prisma": { prisma: { user: { findUnique: async () => { throw new Error("dashboard unavailable"); } } } },
    });
    response = await degraded.GET(new NextRequest("https://memorica.example/api/auth/session"));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    const body = await response.json();
    assert.equal(body.user.id, "verified");
    assert.equal(body.dashboardUnavailable, true);
  } finally { console.error = originalError; }
  console.log("PASS: loading, configured, unconfigured, network and database error states; Google readiness independent of account loading; retry UI; sanitized server errors.");
})().catch(error => { console.error(error); process.exitCode = 1; });
