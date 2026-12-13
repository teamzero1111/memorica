const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const crypto = require("node:crypto");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");
const database = testDatabase("contactpilot");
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
  Object.assign(process.env, { WHATSAPP_APP_SECRET: "synthetic-app-secret-only", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "v".repeat(64), WHATSAPP_PHONE_NUMBER_ID: "1496746570177900", WHATSAPP_BUSINESS_ACCOUNT_ID: "test-waba", SESSION_SECRET: "synthetic-session-key-for-contact-test-only" });
  const { prisma } = load("src/lib/prisma.ts");
  const domain = load("src/lib/whatsapp-contact-test.ts");
  const webhook = load("src/app/api/webhooks/whatsapp/route.ts");
  const user = await prisma.user.create({ data: { name: "Pilot owner", email: "pilot@example.com", googleSub: "synthetic-owner" } });
  const other = await prisma.user.create({ data: { name: "Another organizer", email: "other@example.com", googleSub: "synthetic-other" } });
  const wedding = await prisma.wedding.create({ data: { id: domain.CONTACT_TEST_EVENT_ID, ownerUserId: user.id, slug: "pilot-event", eventTitle: "Pilot event", coupleNames: "Test Couple", date: new Date(), venue: "Test only" } });
  let currentUser = user;
  const mocks = {
    "@/lib/auth": { getAuthenticatedUserFromCookies: async () => currentUser },
    "@/lib/db": { getWeddingAccess: async (id, userId) => ({ isOwner: id === wedding.id && userId === user.id, wedding: { id: wedding.id, eventTitle: wedding.eventTitle } }) },
  };
  const route = load("src/app/api/weddings/[id]/whatsapp/contact-test/route.ts", mocks);
  const context = { params: { id: wedding.id } };
  const req = (method = "GET", body, origin = "https://memorica.example") => new NextRequest(`https://memorica.example/api/weddings/${wedding.id}/whatsapp/contact-test`, { method, headers: { origin, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const sender = "12025550101", phone = "+" + sender;
  const timestamp = () => String(Math.floor(Date.now() / 1000));
  let sequence = 0;
  const message = (type, extra = {}, from = sender) => ({ id: `wamid.synthetic-${++sequence}`, from, timestamp: timestamp(), type, ...extra });
  const envelope = messages => ({ object: "whatsapp_business_account", entry: [{ id: "test-waba", changes: [{ field: "messages", value: { metadata: { phone_number_id: "1496746570177900" }, contacts: [{ profile: { name: "NOT A SHARED CARD" }, wa_id: sender }], messages } }] }] });
  const notify = async (messages, mutate = value => value, signed = true) => {
    const raw = JSON.stringify(mutate(envelope(messages)));
    return webhook.POST(new NextRequest("https://memorica.example/api/webhooks/whatsapp", { method: "POST", headers: { "x-hub-signature-256": signed ? "sha256=" + crypto.createHmac("sha256", process.env.WHATSAPP_APP_SECRET).update(raw).digest("hex") : "sha256=" + "0".repeat(64) }, body: raw }));
  };
  const card = (name, number) => ({ name: { formatted_name: name }, phones: [{ phone: number }], emails: [{ email: "discard@example.com" }], addresses: [{ street: "must not persist" }], birthday: "2000-01-01" });
  const status = async () => (await (await route.GET(req(), context)).json()).test;
  try {
    assert.equal((await route.GET(req(), context)).status, 200);
    currentUser = null; assert.equal((await route.POST(req("POST", { phone }), context)).status, 403);
    currentUser = other; assert.equal((await route.GET(req(), context)).status, 403);
    currentUser = { ...user, accountStatus: "pending" }; assert.equal((await route.GET(req(), context)).status, 403);
    currentUser = { ...user, googleSub: null }; assert.equal((await route.GET(req(), context)).status, 403);
    currentUser = user;
    assert.equal((await route.GET(req(), { params: { id: "another-event" } })).status, 403);
    assert.equal((await route.POST(req("POST", { phone }, "https://untrusted.example"), context)).status, 403);
    assert.equal((await route.DELETE(req("DELETE", undefined, "https://untrusted.example"), context)).status, 403);
    assert.equal((await route.POST(req("POST", { phone: "123" }), context)).status, 400);
    const start = await route.POST(req("POST", { phone }), context);
    assert.equal(start.status, 201); assert.match(start.headers.get("cache-control"), /no-store/);
    const data = await start.json(), codeText = new URL(data.whatsappUrl).searchParams.get("text");
    assert.match(codeText, /^MEMORICA TEST [a-f0-9]{32}$/);
    assert.equal((await route.POST(req("POST", { phone }), context)).status, 409);
    const staged = () => prisma.whatsAppContactTest.findUniqueOrThrow({ where: { userId: user.id } });
    assert(!JSON.stringify(await staged()).includes(codeText.split(" ")[2]), "Persist only the code hash");
    const code = message("text", { text: { body: codeText } });
    assert.equal((await notify([code], undefined, false)).status, 401);
    await notify([code], root => { root.entry[0].id = "other-waba"; return root; });
    await notify([code], root => { root.entry[0].changes[0].value.metadata.phone_number_id = "another-sender"; return root; });
    await notify([{ ...code, from: "12025550102" }]);
    assert.equal((await status()).linked, false);
    const beforeCode = message("contacts", { contacts: [card("Sample One", "+12025550103")] });
    assert.equal((await notify([beforeCode])).status, 503, "Out-of-order card should be retried, never saved without linking");
    assert.equal((await notify([code])).status, 200);
    assert.equal((await status()).linked, true);
    await notify([beforeCode]);
    assert.equal((await status()).contacts.length, 1);
    const batch = message("contacts", { contacts: [card("Sample Two", "+12025550104"), card("Duplicate One", "+12025550103"), card("Invalid number", "invalid"), { phones: [{ phone: "+12025550105" }] }] });
    await Promise.all([notify([batch]), notify([batch])]);
    let view = await status();
    assert.equal(view.contacts.length, 2); assert.equal(view.messagesReceived, 3); assert.equal(view.skipped, 3);
    assert(view.contacts.every(contact => Object.keys(contact).sort().join(",") === "name,phone"));
    const allRows = JSON.stringify(await prisma.whatsAppContactTestContact.findMany());
    assert(!allRows.includes("discard@example.com") && !allRows.includes("must not persist") && !allRows.includes("NOT A SHARED CARD"));
    assert(!JSON.stringify(view).includes("codeHash") && !JSON.stringify(view).includes("senderHash"));
    await notify([message("contacts", { contacts: [card("Wrong sender", "+12025550105")] }, "12025550102")]);
    await notify([message("contacts", { contacts: [card("Old message", "+12025550105")], timestamp: "1" })]);
    assert.equal((await status()).contacts.length, 2);
    await notify([message("document", { document: { id: "must-not-download", filename: "private.vcf" } })]);
    assert.equal((await status()).unsupported, true);
    await notify([message("contacts", { contacts: Array.from({ length: 7 }, (_, i) => card(`Extra ${i}`, `+120255501${String(10 + i).padStart(2, "0")}`)) })]);
    assert.equal((await status()).contacts.length, 5, "Hard cap of five contact numbers");
    currentUser = other; assert.equal((await route.GET(req(), context)).status, 403); assert.equal((await route.DELETE(req("DELETE"), context)).status, 403);
    currentUser = user;
    assert.equal(await prisma.guest.count(), 0); assert.equal(await prisma.whatsAppInvitation.count(), 0);
    assert.equal((await route.DELETE(req("DELETE"), context)).status, 200);
    assert.equal(await status(), null); assert.equal(await prisma.whatsAppContactTestContact.count(), 0); assert.equal(await prisma.whatsAppContactTestReceipt.count(), 0);
    const second = await (await route.POST(req("POST", { phone }), context)).json();
    await notify([code]); assert.equal((await status()).linked, false, "Old code cannot link a new test");
    const secondCode = new URL(second.whatsappUrl).searchParams.get("text");
    await notify([message("contacts", { contacts: [card("Same batch", "+12025550103")] }), message("text", { text: { body: secondCode } })]);
    assert.equal((await status()).contacts.length, 1, "Process a linking code ahead of cards in the same notification");
    await prisma.whatsAppContactTest.update({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal(await status(), null); assert.equal(await prisma.whatsAppContactTestContact.count(), 0);
    assert.equal(await prisma.guest.count(), 0); assert.equal(await prisma.analyticsEvent.count(), 0);
    console.log("PASS: signed real-shaped contact payloads, owner/event/sender isolation, CSRF, one-use code linking, out-of-order retry, concurrent duplicate callbacks, data minimization, limits, expiry and cascading deletion. No guest creation or outbound messages.");
  } finally { await prisma.$disconnect(); await database.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
