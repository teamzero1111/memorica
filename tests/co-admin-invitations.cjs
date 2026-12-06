const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { createRequire } = require("node:module");

const { testDatabase } = require("./helpers/database.cjs");
const database = testDatabase("coadmin");

const moduleCache = new Map();
const SRC_DIR = path.resolve("src");

function resolveTsFile(basePath) {
  for (const candidate of [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, "index.ts"),
  ]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function loadTs(file) {
  const filename = path.resolve(file);
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports;
  const localRequire = createRequire(filename);
  const mod = { exports: {} };
  moduleCache.set(filename, mod);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const customRequire = (name) => {
    if (name.startsWith("@/")) {
      const target = resolveTsFile(path.join(SRC_DIR, name.slice(2)));
      if (target) return loadTs(target);
    }
    if (name.startsWith(".")) {
      const target = resolveTsFile(path.resolve(path.dirname(filename), name));
      if (target) return loadTs(target);
    }
    return localRequire(name);
  };

  new Function("require", "module", "exports", code)(
    customRequire,
    mod,
    mod.exports
  );
  return mod.exports;
}


(async () => {
  database.setup();
  const { prisma } = loadTs("src/lib/prisma.ts");
  const { createWedding, getWeddingAccess, linkUserToMatchingGuestRecords, addGuestsToWedding } = loadTs("src/lib/db.ts");
  const { inviteCoAdmin, emailCoAdminInvitation, coAdminInvitationForUser, acceptCoAdminInvitation } = loadTs("src/lib/co-admin-invitations.ts");
  const { revokeMemberOrInvite } = loadTs("src/lib/roles.ts");
  const originalFetch = global.fetch;
  Object.assign(process.env, { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_isolated_mail_test_key_never_real", EMAIL_FROM: "Memorica <invites@example.com>", MEMORICA_PUBLIC_URL: "https://memorica.example.com" });
  const emails = [];
  global.fetch = async (url, options) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert(options.headers["Idempotency-Key"].startsWith("co-admin/"));
    emails.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ id: "test-email-" + emails.length }) };
  };
  const tokenAt = index => {
    const url = /https:\/\/memorica\.example\.com\/co-admin\/accept#token=([A-Za-z0-9_-]+)/.exec(emails[index].text);
    assert(url, "Email must contain a private-fragment acceptance URL");
    return url[1];
  };
  try {
    const owner = await prisma.user.create({ data: { name: "Event Owner", email: "owner@example.com", googleSub: "test-owner" } });
    const member = await prisma.user.create({ data: { name: "Family Organizer", email: "family@example.com", googleSub: "test-family" } });
    const outsider = await prisma.user.create({ data: { name: "Wrong Account", email: "other@example.com", googleSub: "test-other" } });
    const wedding = await createWedding({ ownerUserId: owner.id, eventType: "Wedding", eventTitle: "Mohit & Reena <Wedding>", date: "2026-12-10", endDate: "2026-12-12", venue: "Test Palace" });
    await assert.rejects(inviteCoAdmin({ weddingId: wedding.id, actorUserId: outsider.id, name: "Family", email: member.email }), /owner/);
    await assert.rejects(inviteCoAdmin({ weddingId: wedding.id, actorUserId: owner.id, name: "Family", email: "invalid" }), /valid Google/);
    const result = await inviteCoAdmin({ weddingId: wedding.id, actorUserId: owner.id, name: "Family <Organizer>", email: "FAMILY@example.com" });
    assert.equal(result.activatedImmediately, false); assert.equal(result.emailStatus, "accepted_by_provider");
    assert.equal(emails.length, 1); assert.deepEqual(emails[0].to, [member.email]);
    assert(emails[0].html.includes("&lt;Wedding&gt;")); assert(emails[0].html.includes("Family &lt;Organizer&gt;"));
    const token = tokenAt(0);
    const invite = await prisma.eventRoleInvite.findFirst({ where: { weddingId: wedding.id, email: member.email } });
    assert(invite.requiresAcceptance); assert.equal(invite.acceptTokenHash.length, 64); assert(!JSON.stringify(invite).includes(token));
    await linkUserToMatchingGuestRecords(member);
    assert.equal((await getWeddingAccess(wedding.id, member.id)).canManage, false, "Sign-in and contact matching must not grant co-admin access");
    await assert.rejects(acceptCoAdminInvitation(token, outsider.id), /different email/);
    await assert.rejects(acceptCoAdminInvitation("bad-token", member.id), /invalid/);
    await assert.rejects(emailCoAdminInvitation(invite.id, outsider.id), /owner/);
    await assert.rejects(emailCoAdminInvitation(invite.id, owner.id), /wait a minute/);
    assert.equal((await coAdminInvitationForUser(token, member.id)).status, "pending");
    await acceptCoAdminInvitation(token, member.id);
    assert.equal((await getWeddingAccess(wedding.id, member.id)).canManage, true);
    await acceptCoAdminInvitation(token, member.id);
    assert.equal(await prisma.eventMembership.count({ where: { weddingId: wedding.id, userId: member.id } }), 1);
    const ownerGuest = await addGuestsToWedding({ weddingId: wedding.id, ownerUserId: owner.id, source: "manual", candidates: [{ name: "Owner Guest", phone: "+919876543210", addedByUserId: outsider.id }] });
    assert.equal(ownerGuest.added[0].addedByUserId, owner.id); assert.equal(ownerGuest.added[0].addedByName, owner.name);
    const familyGuest = await addGuestsToWedding({ weddingId: wedding.id, ownerUserId: member.id, source: "file_import", candidates: [{ name: "Family Guest", phone: "+919876543211" }] });
    assert.equal(familyGuest.added[0].addedByUserId, member.id); assert.equal(familyGuest.added[0].addedByName, member.name);
    await revokeMemberOrInvite({ weddingId: wedding.id, actorUserId: owner.id, targetUserId: member.id });
    await assert.rejects(acceptCoAdminInvitation(token, member.id), /no longer active/);
    assert.equal((await getWeddingAccess(wedding.id, member.id)).canManage, false);
    // Re-inviting a removed organizer produces a new link; the old link is invalid.
    await inviteCoAdmin({ weddingId: wedding.id, actorUserId: owner.id, name: "Family", email: member.email });
    const newToken = tokenAt(1); assert.notEqual(newToken, token);
    await assert.rejects(acceptCoAdminInvitation(token, member.id), /invalid/);
    await prisma.eventRoleInvite.update({ where: { id: invite.id }, data: { expiresAt: new Date(Date.now() - 1), emailLastAttemptAt: new Date(Date.now() - 61000) } });
    await assert.rejects(acceptCoAdminInvitation(newToken, member.id), /expired/);
    const resends = await Promise.allSettled([emailCoAdminInvitation(invite.id, owner.id), emailCoAdminInvitation(invite.id, owner.id)]);
    assert.equal(resends.filter(result => result.status === "fulfilled").length, 1, "Concurrent resends must make only one email request");
    const resentToken = tokenAt(2);
    await assert.rejects(acceptCoAdminInvitation(newToken, member.id), /invalid/);
    await revokeMemberOrInvite({ weddingId: wedding.id, actorUserId: owner.id, inviteId: invite.id });
    await assert.rejects(acceptCoAdminInvitation(resentToken, member.id), /invalid/);
    delete process.env.RESEND_API_KEY;
    const legacy = await prisma.eventRoleInvite.create({ data: { weddingId: wedding.id, invitedByUserId: owner.id, name: "Legacy family", email: "legacy-family@example.com", role: "co_admin" } });
    const legacyResult = await emailCoAdminInvitation(legacy.id, owner.id);
    assert.equal(legacyResult.emailStatus, "not_configured");
    assert.equal((await prisma.eventRoleInvite.findUnique({where:{id:legacy.id}})).status, "revoked");
    assert((await prisma.eventRoleInvite.findUnique({where:{coAdminKey:`${wedding.id}:legacy-family@example.com`}})).requiresAcceptance);
    const unsent = await inviteCoAdmin({ weddingId: wedding.id, actorUserId: owner.id, name: "Not Sent", email: "unsent@example.com" });
    assert.equal(unsent.emailStatus, "not_configured"); assert.equal(emails.length, 3);
    process.env.RESEND_API_KEY = "re_isolated_mail_test_key_never_real";
    global.fetch = async () => ({ ok: false, json: async () => ({ message: "PRIVATE_PROVIDER_ERROR_AND_TOKEN" }) });
    const failure = await inviteCoAdmin({ weddingId: wedding.id, actorUserId: owner.id, name: "Failed", email: "failed@example.com" });
    assert.equal(failure.emailStatus, "unconfirmed"); assert(!JSON.stringify(failure).includes("PRIVATE"));
    const unverified = await prisma.user.create({ data: { name: "Not Google", email: "unverified@example.com" } });
    await assert.rejects(acceptCoAdminInvitation(resentToken, unverified.id), /invited Google/);
    console.log("PASS: explicit Google/email-bound acceptance, hashed tokens, expiry, revocation, repeat acceptance, resend cooldown/rotation, sanitized provider failures, configuration gate and actor-derived guest attribution. No real emails or messages sent.");
  } finally { global.fetch = originalFetch; await prisma.$disconnect(); await database.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
