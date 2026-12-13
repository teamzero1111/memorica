const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const database = require("./helpers/database.cjs").testDatabase("retries");
const cache = new Map();
function load(file, mocks = {}) {
  const filename = path.resolve(file);
  if (!Object.keys(mocks).length && cache.has(filename)) return cache.get(filename).exports;
  const mod = { exports: {} };
  if (!Object.keys(mocks).length) cache.set(filename, mod);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  new Function("require", "module", "exports", code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src", name.slice(2) + ".ts"), mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(filename), name + ".ts"), mocks);
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}
(async () => {
  database.setup();
  for (const key of Object.keys(process.env)) if (key.startsWith("WHATSAPP_")) delete process.env[key];
  Object.assign(process.env, { WHATSAPP_ACCESS_TOKEN: "synthetic-never-real", WHATSAPP_PHONE_NUMBER_ID: "123456", WHATSAPP_INVITATION_TEMPLATE: "memorica_wedding_celebration", WHATSAPP_TEMPLATE_LANGUAGE: "en_US", MEMORICA_PUBLIC_URL: "https://memorica.example" });
  const { prisma } = load("src/lib/prisma.ts");
  const domain = load("src/lib/whatsapp-retries.ts");
  const actualNow = Date.now, originalFetch = global.fetch;
  let tick = actualNow(), sends = 0, mode = "accepted";
  Date.now = () => tick;
  const user = await prisma.user.create({ data: { name: "Owner", email: "owner@example.com", googleSub: "synthetic-google" } });
  const stranger = await prisma.user.create({ data: { name: "Other", email: "other@example.com", googleSub: "synthetic-other" } });
  let actor = user;
  const setupDetails = JSON.stringify({ groomName: "Test Groom", brideName: "Test Bride", card: { id: "syntheticcard", name: "Test card", mime: "image/jpeg" } });
  const event = await prisma.wedding.create({ data: { ownerUserId: user.id, slug: "retry-event", eventTitle: "Test Wedding", coupleNames: "Test Couple", date: new Date(tick + 20 * domain.RETRY_DELAY_MS), endDate: new Date(tick + 21 * domain.RETRY_DELAY_MS), venue: "Test venue", setupDetails } });
  const secondEvent = await prisma.wedding.create({ data: { ownerUserId: user.id, slug: "retry-second", eventTitle: "Second Event", coupleNames: "Test Couple", date: event.date, endDate: event.endDate, venue: "Test venue", setupDetails } });
  const route = load("src/app/api/weddings/[id]/whatsapp/route.ts", { "@/lib/auth": { getAuthenticatedUserFromCookies: async () => actor } });
  const guest = async (suffix, eventId = event.id, phone) => prisma.guest.create({ data: { weddingId: eventId, name: "Synthetic " + suffix, phone: phone || `+1202555${String(suffix).padStart(4, "0")}` } });
  const send = (g, automatic = true) => route.POST(new NextRequest(`https://memorica.example/api/weddings/${g.weddingId}/whatsapp`, { method: "POST", body: JSON.stringify({ guestId: g.id, invitationKey: "overall", consentConfirmed: true, autoRetryEnabled: automatic }) }), { params: { id: g.weddingId } });
  const current = g => prisma.whatsAppInvitation.findUniqueOrThrow({ where: { guestId_invitationKey: { guestId: g.id, invitationKey: "overall" } } });
  const report = async (g, status = "failed", code = 131049, override = {}) => {
    const row = await current(g);
    await domain.applyInvitationReport({ messageId: row.messageId, attemptToken: row.attemptToken, status, statusAt: new Date(tick), errorCode: status === "failed" ? code : null, error: status === "failed" ? `Meta code ${code}: synthetic failure` : null, ...override });
  };
  const patch = (g, id, enabled, origin = "https://memorica.example") => route.PATCH(new NextRequest(`https://memorica.example/api/weddings/${g.weddingId}/whatsapp`, { method: "PATCH", headers: { origin }, body: JSON.stringify({ deliveryId: id, enabled }) }), { params: { id: g.weddingId } });
  global.fetch = async (url, options) => {
    assert.equal(String(url), "https://graph.facebook.com/v25.0/123456/messages");
    assert.equal(options.headers.Authorization, "Bearer synthetic-never-real");
    sends++;
    if (mode === "uncertain") throw new TypeError("synthetic network ambiguity");
    if (typeof mode === "number") return new Response(JSON.stringify({ error: { code: mode, message: "must not expose raw provider content" } }), { status: 400 });
    const payload = JSON.parse(options.body), id = `wamid.test-${sends}`;
    if (mode === "early") await domain.applyInvitationReport({ messageId: id, attemptToken: payload.biz_opaque_callback_data, status: "delivered", statusAt: new Date(tick), errorCode: null, error: null });
    return new Response(JSON.stringify({ messages: [{ id }] }), { status: 200 });
  };
  try {
    const a = await guest(100);
    assert.equal((await send(a)).status, 200);
    const first = await current(a); assert.equal(first.autoRetryEnabled, true); assert.equal(first.retryCount, 0);
    tick = Math.max(tick, first.createdAt.getTime() + 1, actualNow());
    await report(a); let row = await current(a);
    assert.equal(row.nextRetryAt.getTime(), tick + domain.RETRY_DELAY_MS);
    await report(a); assert.equal((await current(a)).nextRetryAt.getTime(), row.nextRetryAt.getTime(), "Duplicate webhook must not postpone the retry");
    tick += domain.RETRY_DELAY_MS - 1;
    await domain.runInvitationRetries(); assert.equal(sends, 1, "No send before the full 24 hours");
    tick++;
    await Promise.all([domain.runInvitationRetries(), domain.runInvitationRetries()]);
    assert.equal(sends, 2, "Concurrent workers send only one retry");
    row = await current(a); assert.equal(row.retryCount, 1); assert.equal(row.status, "accepted");
    const attempts = await prisma.whatsAppInvitationAttempt.findMany({ where: { invitationId: row.id } }); assert.equal(attempts.length, 2);
    await domain.applyInvitationReport({ messageId: first.messageId, attemptToken: first.attemptToken, status: "failed", statusAt: new Date(tick), errorCode: 131049, error: "Meta code 131049: stale" });
    assert.equal((await current(a)).status, "accepted");
    await report(a); tick += domain.RETRY_DELAY_MS;
    await domain.runInvitationRetries(); assert.equal((await current(a)).retryCount, 2);
    await report(a); tick += domain.RETRY_DELAY_MS;
    await domain.runInvitationRetries(); assert.equal((await current(a)).retryCount, 3);
    await report(a); assert.equal((await current(a)).nextRetryAt, null); assert.equal((await current(a)).retryStoppedReason, "limit_reached");
    const cappedSends = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, cappedSends);

    const b = await guest(101); await send(b); await report(b); row = await current(b);
    assert.equal((await patch(b, row.id, false, "https://untrusted.example")).status, 403);
    actor = stranger; assert.equal((await patch(b, row.id, false)).status, 403); actor = user;
    assert.equal((await patch(b, row.id, false)).status, 200);
    const beforeCancel = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeCancel);

    const c = await guest(102); await send(c);
    const c2 = await guest(103, secondEvent.id, c.phone);
    await send(c2); // Two accepted attempts before the first asynchronous failure.
    await report(c);
    const c3 = await guest(113, secondEvent.id, c.phone);
    const beforeCrossEvent = sends;
    assert.equal((await send(c3, false)).status, 409); assert.equal(sends, beforeCrossEvent);
    assert.equal((await send(c3, true)).status, 202); assert.equal((await current(c3)).status, "queued"); assert.equal(sends, beforeCrossEvent, "Another event must not bypass the recipient cooldown");
    await patch(c3, (await current(c3)).id, false);
    assert.equal((await current(c3)).nextRetryAt, null);
    assert.equal((await send(c3, true)).status, 202); assert((await current(c3)).nextRetryAt, "Explicitly sending again can requeue a cancelled first send without fabricating a Meta failure");
    await report(c2, "failed", 131050); tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeCrossEvent, "Opt-out stops all events for the recipient");

    const d = await guest(104); await send(d); await report(d); await report(d, "delivered");
    const beforeDelivery = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeDelivery); assert.equal((await current(d)).autoRetryEnabled, false);
    const e = await guest(105); await send(e); await report(e); await prisma.guest.update({ where: { id: e.id }, data: { rsvpStatus: "yes" } });
    const beforeRsvp = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeRsvp);

    const f = await guest(106); mode = "uncertain"; assert.equal((await send(f)).status, 502); mode = "accepted";
    assert.equal((await current(f)).status, "unconfirmed"); assert.equal((await current(f)).nextRetryAt, null);
    const beforeUnknown = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeUnknown);
    const h = await guest(107); mode = 190; assert.equal((await send(h)).status, 502); mode = "accepted"; assert.equal((await current(h)).nextRetryAt, null);
    const i = await guest(108); mode = 131049; assert.equal((await (await send(i)).json()).status, "retry_scheduled"); mode = "accepted"; assert.equal((await current(i)).nextRetryAt.getTime(), tick + domain.RETRY_DELAY_MS);
    await patch(i, (await current(i)).id, false);

    const j = await guest(109); mode = "early"; await send(j); mode = "accepted"; assert.equal((await current(j)).status, "delivered", "Early callback must survive Accepted write");
    const k = await guest(110); await send(k, false); await report(k);
    assert.equal((await current(k)).nextRetryAt, null, "Original sends may opt out of automation");
    row = await current(k); assert.equal((await patch(k, row.id, true)).status, 200);
    assert.equal((await current(k)).nextRetryAt.getTime(), tick + domain.RETRY_DELAY_MS);
    await prisma.user.update({ where: { id: user.id }, data: { accountStatus: "pending" } });
    const beforeRevocation = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeRevocation, "Revoked/unverified send authorization stops retries");
    await prisma.user.update({ where: { id: user.id }, data: { accountStatus: "verified" } });

    const l = await guest(111); await send(l); await report(l); await prisma.guest.update({ where: { id: l.id }, data: { phone: "+12025550199" } });
    const beforePhoneChange = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforePhoneChange, "Never send the old consent to a changed number");
    const m = await guest(112); await send(m); await report(m);
    await prisma.wedding.update({ where: { id: event.id }, data: { date: new Date(tick - 2 * domain.RETRY_DELAY_MS), endDate: new Date(tick - 2 * domain.RETRY_DELAY_MS) } });
    const beforeCutoff = sends; tick += domain.RETRY_DELAY_MS; await domain.runInvitationRetries(); assert.equal(sends, beforeCutoff, "Expired events stop retrying");
    const diagnostics = await (await route.GET(new NextRequest(`https://memorica.example/api/weddings/${event.id}/whatsapp`), { params: { id: event.id } })).json();
    assert(diagnostics.deliveries.every(r => !r.recipient && !r.attemptToken));
    assert(diagnostics.deliveries.some(r => r.retryCount === 3));
    console.log("PASS: 24-hour timing, max three retries, concurrent workers, per-attempt callbacks, cross-event recipient cooldown, opt-out, cancellation/RBAC/CSRF, delivery and RSVP stops, unknown outcomes, configuration failures, explicit old-failure enrollment, changed numbers, event cutoff and private diagnostics. All Meta calls mocked.");
  } finally { global.fetch = originalFetch; Date.now = actualNow; await prisma.$disconnect(); await database.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
