const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { createRequire } = require("node:module");

const { testDatabase } = require("./helpers/database.cjs");
const database = testDatabase("inviteclaim");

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
  const { normalizeEventSetup } = loadTs("src/lib/event-setup.ts");
  const {
    addGuestsToWedding,
    createWedding,
    getWeddingAccess,
    resetGuestInvitationClaim,
    submitGuestRsvp,
    upsertVerifiedUser,
  } = loadTs("src/lib/db.ts");

  try {
    const owner = await prisma.user.create({
      data: {
        name: "Event Owner",
        email: "claim-owner@example.com",
        googleSub: "claim-owner",
      },
    });
    const wedding = await createWedding({
      ownerUserId: owner.id,
      eventType: "Wedding",
      eventTitle: "Claim Test Wedding",
      date: "2026-12-10",
      endDate: "2026-12-12",
      venue: "Test Palace",
    });
    const setup = normalizeEventSetup({
      groomName: "Ravi",
      brideName: "Asha",
      card: { id: "claimcard123", name: "card.pdf", mime: "application/pdf" },
    });
    await prisma.wedding.update({
      where: { id: wedding.id },
      data: { setupDetails: JSON.stringify(setup) },
    });

    const addOne = await addGuestsToWedding({
      weddingId: wedding.id,
      ownerUserId: owner.id,
      source: "manual",
      candidates: [{ name: "Asha Guest", phone: "+919876543210" }],
    });
    const guestId = addOne.added[0].id;
    const firstGuest = await prisma.guest.findUnique({ where: { id: guestId } });
    assert(firstGuest, "Guest must be created");
    const token = firstGuest.inviteToken;

    // 1. First verified Google account claims the personal link.
    const first = await upsertVerifiedUser({
      name: "Asha Guest",
      email: "asha.claim@example.com",
      googleSub: "claim-sub-a",
      claimInviteToken: token,
    });
    assert.equal(first.claimStatus, "linked");
    assert(first.newlyLinkedWeddings.includes(wedding.id));

    let guest = await prisma.guest.findUnique({ where: { id: guestId } });
    assert.equal(guest.linkedUserId, first.user.id);
    let membership = await prisma.eventMembership.findUnique({
      where: {
        weddingId_userId: { weddingId: wedding.id, userId: first.user.id },
      },
    });
    assert(membership);
    assert.equal(membership.role, "guest");
    assert.equal(membership.linkedGuestId, guestId);
    assert.equal(membership.membershipStatus, "active");

    let access = await getWeddingAccess(wedding.id, first.user.id);
    assert.equal(access.canViewUpdates, false, "Claiming a link does not unlock updates before Yes RSVP");
    assert.equal(access.guestRecord.id, guestId);

    // 2. A different Google account cannot claim or link through the same link.
    const second = await upsertVerifiedUser({
      name: "Someone Else",
      email: "other.claim@example.com",
      googleSub: "claim-sub-b",
      claimInviteToken: token,
    });
    assert.equal(second.claimStatus, "already_claimed_by_other");
    guest = await prisma.guest.findUnique({ where: { id: guestId } });
    assert.equal(guest.linkedUserId, first.user.id, "Claim must stay with the first account");
    assert.equal(
      await prisma.eventMembership.count({
        where: { weddingId: wedding.id, userId: second.user.id },
      }),
      0,
      "A rejected claimant must not receive a membership"
    );
    access = await getWeddingAccess(wedding.id, second.user.id);
    assert.equal(access.canViewUpdates, false);
    assert.equal(access.guestRecord, undefined);

    // 3. The same account can sign in again without losing the claim.
    const again = await upsertVerifiedUser({
      name: "Asha Guest",
      email: "asha.claim@example.com",
      googleSub: "claim-sub-a",
      claimInviteToken: token,
    });
    assert.equal(again.user.id, first.user.id);
    assert.equal(again.claimStatus, "linked");
    assert.equal(
      await prisma.guest.count({
        where: { weddingId: wedding.id, linkedUserId: first.user.id },
      }),
      1
    );

    // 4. Once claimed, the personalized link is locked for anonymous and other accounts.
    await assert.rejects(
      submitGuestRsvp({
        weddingSlugOrId: wedding.slug,
        inviteToken: token,
        name: "Asha Guest",
        rsvpStatus: "yes",
      }),
      /already linked/i,
      "Anonymous RSVP through a claimed link must be rejected"
    );
    await assert.rejects(
      submitGuestRsvp({
        weddingSlugOrId: wedding.slug,
        inviteToken: token,
        name: "Someone Else",
        email: "other.claim@example.com",
        rsvpStatus: "yes",
        authenticatedUserId: second.user.id,
      }),
      /already linked/i,
      "A different Google account must not RSVP through the claimed link"
    );
    const ownerRsvp = await submitGuestRsvp({
      weddingSlugOrId: wedding.slug,
      inviteToken: token,
      name: "Asha Guest",
      rsvpStatus: "yes",
      authenticatedUserId: first.user.id,
    });
    assert.equal(ownerRsvp.guest.rsvpStatus, "yes");

    // 5. Contact matching cannot steal a claimed guest.
    const addTwo = await addGuestsToWedding({
      weddingId: wedding.id,
      ownerUserId: owner.id,
      source: "manual",
      candidates: [
        { name: "Ravi Guest", email: "ravi.claim@example.com", phone: "+919876543211" },
      ],
    });
    const raviGuestId = addTwo.added[0].id;
    const raviToken = addTwo.added[0].inviteToken;
    const raviClaimer = await upsertVerifiedUser({
      name: "Ravi Guest",
      email: "ravi.claimer@example.com",
      googleSub: "claim-sub-d",
      claimInviteToken: raviToken,
    });
    assert.equal(raviClaimer.claimStatus, "linked");
    const emailOnly = await upsertVerifiedUser({
      name: "Email Matcher",
      email: "ravi.claim@example.com",
      googleSub: "claim-sub-e",
    });
    assert.equal(emailOnly.claimStatus, null);
    guest = await prisma.guest.findUnique({ where: { id: raviGuestId } });
    assert.equal(guest.linkedUserId, raviClaimer.user.id);
    assert.equal(
      await prisma.eventMembership.count({
        where: { weddingId: wedding.id, userId: emailOnly.user.id },
      }),
      0,
      "Email/phone matching must not attach a second account to a claimed guest"
    );

    // 5b. Contact-detail RSVPs cannot edit a guest claimed by another account.
    await assert.rejects(
      submitGuestRsvp({
        weddingSlugOrId: wedding.slug,
        name: "Impostor Guest",
        email: "ravi.claim@example.com",
        phone: "+919876543211",
        rsvpStatus: "no",
        authenticatedUserId: second.user.id,
      }),
      /claimed/i,
      "Contact matching must not edit a guest claimed by another account"
    );
    await assert.rejects(
      submitGuestRsvp({
        weddingSlugOrId: wedding.slug,
        name: "Impostor Guest",
        email: "ravi.claim@example.com",
        phone: "+919876543211",
        rsvpStatus: "no",
      }),
      /claimed/i,
      "Anonymous contact matching must not edit a claimed guest"
    );
    guest = await prisma.guest.findUnique({ where: { id: raviGuestId } });
    assert.equal(guest.linkedUserId, raviClaimer.user.id);
    assert.equal(guest.name, "Ravi Guest");
    assert.equal(guest.email, "ravi.claim@example.com");
    assert.equal(guest.phone, "+919876543211");
    assert.equal(guest.rsvpStatus, "pending");
    const ownContactUpdate = await submitGuestRsvp({
      weddingSlugOrId: wedding.slug,
      name: "Ravi Guest",
      email: "ravi.claim@example.com",
      phone: "+919876543211",
      rsvpStatus: "maybe",
      authenticatedUserId: raviClaimer.user.id,
    });
    assert.equal(ownContactUpdate.guest.id, raviGuestId);
    assert.equal(ownContactUpdate.guest.rsvpStatus, "maybe");

    // 6. Unclaimed personal links still allow frictionless anonymous RSVP.
    const addThree = await addGuestsToWedding({
      weddingId: wedding.id,
      ownerUserId: owner.id,
      source: "manual",
      candidates: [{ name: "Unclaimed Guest", phone: "+919876543212" }],
    });
    const unclaimed = await submitGuestRsvp({
      weddingSlugOrId: wedding.slug,
      inviteToken: addThree.added[0].inviteToken,
      name: "Unclaimed Guest",
      rsvpStatus: "maybe",
    });
    assert.equal(unclaimed.guest.rsvpStatus, "maybe");

    // 7. Only organizers can reset a claim.
    await assert.rejects(
      resetGuestInvitationClaim({
        weddingId: wedding.id,
        actorUserId: second.user.id,
        guestId,
      }),
      /owner|co-admin/i
    );

    // 8. Host reset unbinds the account, revokes guest access, and allows re-claiming.
    const reset = await resetGuestInvitationClaim({
      weddingId: wedding.id,
      actorUserId: owner.id,
      guestId,
    });
    assert.equal(reset.linkedUserId, null);
    guest = await prisma.guest.findUnique({ where: { id: guestId } });
    assert.equal(guest.linkedUserId, null);
    assert.equal(
      await prisma.eventMembership.count({
        where: { weddingId: wedding.id, userId: first.user.id },
      }),
      0,
      "Guest-role membership must be revoked on reset"
    );
    assert.equal(
      await prisma.eventMembership.count({
        where: { weddingId: wedding.id, userId: owner.id, role: "host" },
      }),
      1,
      "Organizer roles must remain untouched"
    );

    const reopened = await submitGuestRsvp({
      weddingSlugOrId: wedding.slug,
      inviteToken: token,
      name: "Asha Guest",
      rsvpStatus: "no",
    });
    assert.equal(reopened.guest.rsvpStatus, "no");

    const newClaimer = await upsertVerifiedUser({
      name: "Asha Guest New Account",
      email: "asha.new@example.com",
      googleSub: "claim-sub-f",
      claimInviteToken: token,
    });
    assert.equal(newClaimer.claimStatus, "linked");
    guest = await prisma.guest.findUnique({ where: { id: guestId } });
    assert.equal(guest.linkedUserId, newClaimer.user.id);

    console.log(
      "PASS: first-claim binding, cross-account rejection, idempotent re-sign-in, locked RSVP link, protected email matching, contact-edit protection, frictionless unclaimed RSVP, organizer-only reset and re-claim. No real accounts or messages used."
    );
  } finally {
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
