const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");

const database = testDatabase("hostalerts");
const modules = new Map();
let activeUser;
function load(file) {
  const location = path.resolve(file);
  if (modules.has(location)) return modules.get(location).exports;
  const mod = { exports: {} };
  modules.set(location, mod);
  const code = ts.transpileModule(fs.readFileSync(location, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("require", "module", "exports", code)(id => {
    if (id === "@/lib/auth") return {
      getAuthenticatedUserFromCookies: async () => activeUser,
      createDatabaseSession: async () => ({ rawToken: "test-session", expiresAt: new Date(Date.now() + 60_000) }),
      SESSION_COOKIE_NAME: "wm_prod_session",
    };
    if (id.startsWith("@/")) return load(path.resolve("src", id.slice(2) + ".ts"));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(location), id + ".ts"));
    return require(id);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  const { prisma } = load("src/lib/prisma.ts");
  try {
    const { createWedding, updateWedding } = load("src/lib/db.ts");
    const workspace = load("src/lib/routes/weddings/[id]/route.ts");
    const weddingCollection = load("src/lib/routes/weddings/route.ts");
    const { runHostApprovalAlerts } = load("src/lib/whatsapp-host-approval-alerts.ts");
    const makeUser = name => prisma.user.create({
      data: { name, email: name + "@example.test", googleSub: name, accountStatus: "verified" },
    });
    const [owner, coAdmin, ...guests] = await Promise.all(["Alex", "Sam", "Pat", "Lee", "Chris", "Robin", "Taylor"].map(makeUser));
    const phone = "+12025550100";
    const eventInput = {
      ownerUserId: owner.id, eventType: "Wedding", eventTitle: "Alex and Sam’s Wedding",
      date: "2027-04-10", endDate: "2027-04-10", venue: "Sample Venue",
    };
    await assert.rejects(createWedding({ ...eventInput, hostApprovalAlerts: { phone: "", optedIn: true } }), /valid host WhatsApp number/);
    activeUser = owner;
    const created = await weddingCollection.POST(new NextRequest("https://memorica.example/api/weddings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...eventInput, hostApprovalAlerts: { phone, optedIn: true } }),
    }));
    assert.equal(created.status, 201);
    const { wedding: event } = await created.json();
    assert.equal(event.hostApprovalWhatsApp, undefined, "Public event data must not include the host number");
    await prisma.eventMembership.create({ data: { weddingId: event.id, userId: coAdmin.id, role: "co_admin" } });
    const eventParams = { params: { id: event.id } };
    const req = new NextRequest(`https://memorica.example/api/weddings/${event.id}`);
    activeUser = owner;
    assert.deepEqual((await (await workspace.GET(req, eventParams)).json()).hostApprovalAlerts, { phone, optedIn: true });
    activeUser = coAdmin;
    assert.equal((await (await workspace.GET(req, eventParams)).json()).hostApprovalAlerts, undefined);
    await assert.rejects(updateWedding(event.id, coAdmin.id, { hostApprovalAlerts: { phone, optedIn: false } }), /event owner/);

    const sent = [];
    const transport = async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return Response.json({ messages: [{ id: "wamid.mock" }] });
    };
    Object.assign(process.env, {
      WHATSAPP_HOST_APPROVAL_ALERTS_ENABLED: "true",
      WHATSAPP_HOST_APPROVAL_ALERT_TEMPLATE_APPROVED: "false",
      WHATSAPP_HOST_APPROVAL_ALERTS_START_AT: new Date(Date.now() - 30_000).toISOString(),
      WHATSAPP_PHONE_NUMBER_ID: "123456789",
      WHATSAPP_ACCESS_TOKEN: "synthetic-no-network",
      MEMORICA_PUBLIC_URL: "https://memorica-gamma.vercel.app",
    });

    const createRequest = (i, when) => prisma.guest.create({ data: {
      weddingId: event.id, inviteToken: "host-alerts-" + i, linkedUserId: guests[i].id,
      name: guests[i].name, accessRequestedAt: when, rsvpUpdatedAt: when, rsvpStatus: "yes", accessStatus: "pending",
    } });
    const first = await createRequest(0, new Date());
    const second = await createRequest(1, new Date());
    await createRequest(3, new Date(Date.now() - 60_000));
    assert.deepEqual(await runHostApprovalAlerts(transport), { attempted: 0, accepted: 0 });
    process.env.WHATSAPP_HOST_APPROVAL_ALERT_TEMPLATE_APPROVED = "true";
    await Promise.all([runHostApprovalAlerts(transport), runHostApprovalAlerts(transport)]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].template.name, "memorica_host_guest_approval_pending");
    assert.equal(sent[0].to, "12025550100");
    assert.deepEqual(sent[0].template.components[0].parameters.map(item => item.text), ["Alex", event.eventTitle, "2"]);
    assert.equal(sent[0].template.components[1].parameters[0].text, `${event.id}?tab=guests&filter=waiting`);
    await createRequest(2, new Date());
    await runHostApprovalAlerts(transport);
    assert.equal(sent.length, 1, "New requests join the existing batch while older requests are still pending");

    await prisma.guest.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { accessStatus: "approved", accessRequestedAt: null },
    });
    await runHostApprovalAlerts(transport);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].template.components[0].parameters[2].text, "1");

    await updateWedding(event.id, owner.id, { hostApprovalAlerts: { phone, optedIn: false } });
    await createRequest(4, new Date());
    assert.deepEqual(await runHostApprovalAlerts(transport), { attempted: 0, accepted: 0 });
    console.log("Host approval alerts passed: owner-only settings, consent, template approval gate, fresh requests, batching, and linked roster. Transport simulated.");
  } finally {
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
