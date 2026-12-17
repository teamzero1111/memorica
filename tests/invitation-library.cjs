const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");

const database = testDatabase("invlibrary");

function load(file, mocks = {}) {
  const filename = path.resolve(file);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", code)((name) => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src", name.slice(2) + ".ts"), mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(filename), name + ".ts"), mocks);
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  try {
    const { prisma } = load("src/lib/prisma.ts");
    const { createWedding, updateWedding } = load("src/lib/db.ts");
    const { parseEventSetup, invitationOptions } = load("src/lib/event-setup.ts");
    const { getInvitationLibraryForEvent, resolveInvitationChoiceForEvent, resolvePublicInvitationChoice } = load("src/lib/invitations.ts");
    const { normalizeInvitationPreview } = load("src/lib/invitation-preview.ts");

    const owner = await prisma.user.create({ data: { name: "Library Owner", email: "library-owner@example.com", googleSub: "library-owner", onboardingCompleted: true } });
    const coadmin = await prisma.user.create({ data: { name: "Library Co-admin", email: "library-coadmin@example.com", googleSub: "library-coadmin", onboardingCompleted: true } });
    const guestUser = await prisma.user.create({ data: { name: "Library Guest", email: "library-guest@example.com", googleSub: "library-guest", onboardingCompleted: true } });
    const event = await createWedding({
      ownerUserId: owner.id,
      eventType: "Wedding",
      eventTitle: "Aarav Weds Diya",
      date: "2027-02-14",
      endDate: "2027-02-15",
      venue: "Jaipur",
    });
    await prisma.eventMembership.create({ data: { weddingId: event.id, userId: coadmin.id, role: "co_admin", membershipStatus: "active" } });

    const makeAsset = (name, mime) => prisma.eventAsset.create({
      data: { weddingId: event.id, name, mime, data: Buffer.from([1, 2, 3, 4]) },
    });
    const overallAsset = await makeAsset("family-card.pdf", "application/pdf");
    const ceremonyAsset = await makeAsset("haldi.jpg", "image/jpeg");
    const replacementAsset = await makeAsset("new-overall.jpg", "image/jpeg");
    const receptionAsset = await makeAsset("reception.pdf", "application/pdf");
    const extraAsset = await makeAsset("extra-ceremony.png", "image/png");
    const photo1 = await makeAsset("cover.jpg", "image/jpeg");
    const photo2 = await makeAsset("second.jpg", "image/jpeg");

    const media = (asset) => ({ id: asset.id, name: asset.name, mime: asset.mime });

    // The form mirrors its unsaved default into setup before its first save.
    // That new card must not be mistaken for an already-persisted legacy link.
    const firstEvent = await createWedding({ ownerUserId: owner.id, eventType: "Wedding", eventTitle: "First Upload Event", date: "2027-06-01", endDate: "2027-06-02", venue: "Jaipur" });
    const firstAsset = await prisma.eventAsset.create({ data: { weddingId: firstEvent.id, name: "first.pdf", mime: "application/pdf", data: Buffer.from([1, 2]) } });
    await updateWedding(firstEvent.id, owner.id, {
      setup: { invitationDesign: "uploaded", groomName: "Aman", brideName: "Ria", card: media(firstAsset), photos: [], subEvents: [] },
      invitations: { items: [{ id: "first-upload", linkKey: "overall", name: "Family", target: "overall", isDefault: true, assetId: firstAsset.id }], clearedTargets: [] },
    });
    assert.equal(await prisma.invitationCard.count({ where: { weddingId: firstEvent.id } }), 1);

    // Start with a legacy event: uploaded overall card, a ceremony-specific
    // card, and a ceremony that inherits the overall invitation.
    const legacySetup = {
      invitationDesign: "uploaded",
      groomName: "Aarav",
      brideName: "Diya",
      card: media(overallAsset),
      photos: [],
      subEvents: [
        { id: "haldi", name: "Haldi", from: "2027-02-14T10:00", to: "2027-02-14T12:00", remarks: "Yellow", card: media(ceremonyAsset), useOverallInvitation: false },
        { id: "reception", name: "Reception", from: "2027-02-15T18:00", to: "2027-02-15T22:00", remarks: "", card: null, useOverallInvitation: true },
      ],
    };
    await updateWedding(event.id, owner.id, { setup: legacySetup });

    const weddingAfterLegacy = await prisma.wedding.findUniqueOrThrow({ where: { id: event.id } });
    const derived = await getInvitationLibraryForEvent({ id: event.id, eventTitle: weddingAfterLegacy.eventTitle, setup: parseEventSetup(weddingAfterLegacy.setupDetails) });
    assert.deepEqual(derived.map((item) => [item.linkKey, item.target, item.name]).sort(), [
      ["haldi", "haldi", "Haldi invitation"],
      ["overall", "overall", "Overall invitation"],
    ]);
    assert.equal(derived.find((item) => item.linkKey === "overall").isDefault, true);
    assert.equal(derived.find((item) => item.linkKey === "overall").asset.mime, "application/pdf", "Legacy PDF metadata must survive loading");
    assert.equal(derived.find((item) => item.linkKey === "haldi").asset.id, ceremonyAsset.id);

    // Backward-compatible links before any library row exists.
    let choice = await resolvePublicInvitationChoice(weddingAfterLegacy, "haldi");
    assert.equal(choice.card.id, ceremonyAsset.id);
    assert.equal(choice.title, "Haldi");
    choice = await resolvePublicInvitationChoice(weddingAfterLegacy, "reception");
    assert.equal(choice.card.id, overallAsset.id);
    assert.equal(choice.title, "Reception");
    assert.equal(choice.target, "reception");

    // First library save: rename internal names, replace the overall default
    // with a new library row, add a new card for the reception ceremony, and
    // attach a non-default extra ceremony card.
    const saved = await updateWedding(event.id, owner.id, {
      setup: legacySetup,
      invitations: {
        items: [
          { id: "overall", linkKey: "overall", name: "Family invitation", target: "overall", isDefault: false, assetId: overallAsset.id },
          { id: "new-overall-id", linkKey: "new-overall-link", name: "Office friends", target: "overall", isDefault: true, assetId: replacementAsset.id },
          { id: "haldi", linkKey: "haldi", name: "Mehndi card", target: "haldi", isDefault: true, assetId: ceremonyAsset.id },
          { id: "rec-custom", linkKey: "reception-card-link", name: "Reception invite", target: "reception", isDefault: true, assetId: receptionAsset.id },
          { id: "haldi-extra", linkKey: "haldi-extra-link", name: "Haldi backup", target: "haldi", isDefault: false, assetId: extraAsset.id },
        ],
        clearedTargets: [],
      },
    });

    assert.equal(saved.setup.card.id, replacementAsset.id, "Default overall invitation is mirrored into setup");
    assert.equal(saved.setup.subEvents.find((sub) => sub.id === "haldi").card.id, ceremonyAsset.id);
    assert.equal(saved.setup.subEvents.find((sub) => sub.id === "reception").card.id, receptionAsset.id);
    assert.equal(saved.setup.subEvents.find((sub) => sub.id === "reception").useOverallInvitation, false);

    const persisted = await prisma.invitationCard.findMany({ where: { weddingId: event.id }, orderBy: { createdAt: "asc" } });
    assert.equal(persisted.length, 5);
    const library = await getInvitationLibraryForEvent({ id: event.id, eventTitle: saved.eventTitle, setup: saved.setup });
    assert.equal(library.length, 5, "Persisted rows replace legacy derivation without duplicates");
    const byLink = new Map(library.map((item) => [item.linkKey, item]));
    const originalCard = library.find(item => item.name === "Family invitation");
    assert(originalCard);
    assert.notEqual(originalCard.id, "overall", "Legacy virtual IDs must not become global database IDs");
    choice = await resolvePublicInvitationChoice(await prisma.wedding.findUniqueOrThrow({ where: { id: event.id } }), "overall");
    assert.equal(choice.card.id, replacementAsset.id, "Old overall link follows the new default even while the old card is retained");
    choice = await resolvePublicInvitationChoice(await prisma.wedding.findUniqueOrThrow({ where: { id: event.id } }), originalCard.linkKey);
    assert.equal(choice.card.id, overallAsset.id, "The retained card's own link still opens its original file");
    assert.equal(byLink.get("new-overall-link").name, "Office friends");
    assert.equal(byLink.get("new-overall-link").isDefault, true);
    assert.equal(byLink.get("new-overall-link").publicTitle, "Aarav Weds Diya");
    assert.equal(byLink.get("reception-card-link").publicTitle, "Reception");
    assert.equal(byLink.get("reception-card-link").target, "reception");
    assert.equal(byLink.get("haldi-extra-link").isDefault, false);
    assert.equal(byLink.get("haldi-extra-link").publicTitle, "Haldi");

    // Internal names are never part of public setup or public invitation payloads.
    const publicSetupJson = JSON.stringify(parseEventSetup((await prisma.wedding.findUniqueOrThrow({ where: { id: event.id } })).setupDetails));
    for (const internal of ["Family invitation", "Office friends", "Mehndi card", "Reception invite", "Haldi backup"]) {
      assert(!publicSetupJson.includes(internal), `Internal name leaked into setup: ${internal}`);
    }

    // Stable link keys survive replacement, and existing ceremony links follow
    // the ceremony's current default even when its row has a generated key.
    const replaced = await updateWedding(event.id, owner.id, {
      setup: saved.setup,
      invitations: {
        items: [
          { id: "new-overall-id", linkKey: "new-overall-link", name: "Office friends", target: "overall", isDefault: true, assetId: overallAsset.id },
          { id: "rec-custom", linkKey: "reception-card-link", name: "Reception invite", target: "reception", isDefault: true, assetId: receptionAsset.id },
          { id: "haldi-extra", linkKey: "haldi-extra-link", name: "Haldi backup", target: "haldi", isDefault: false, assetId: extraAsset.id },
        ],
        clearedTargets: ["haldi"],
      },
    });
    assert.equal(replaced.setup.card.id, overallAsset.id);
    assert.equal(replaced.setup.subEvents.find((sub) => sub.id === "haldi").useOverallInvitation, true, "Cleared ceremony default inherits overall");
    assert.equal(replaced.setup.subEvents.find((sub) => sub.id === "haldi").card, null);

    const replacedWedding = await prisma.wedding.findUniqueOrThrow({ where: { id: event.id } });
    const replacedSetup = parseEventSetup(replacedWedding.setupDetails);
    const replacedRows = await prisma.invitationCard.findMany({ where: { weddingId: event.id } });
    assert.equal(replacedRows.length, 3);
    assert.equal(replacedRows.find((row) => row.id === "new-overall-id").linkKey, "new-overall-link");
    assert.equal(replacedRows.find((row) => row.id === "new-overall-id").assetId, overallAsset.id);
    assert.equal(replacedRows.find((row) => row.id === "rec-custom").linkKey, "reception-card-link");
    assert.equal(replacedRows.find((row) => row.id === "rec-custom").assetId, receptionAsset.id);

    choice = await resolveInvitationChoiceForEvent({ id: event.id, eventTitle: replacedWedding.eventTitle, setup: replacedSetup }, "overall");
    assert.equal(choice.card.id, overallAsset.id);
    assert.equal(choice.title, "Aarav Weds Diya");
    choice = await resolveInvitationChoiceForEvent({ id: event.id, eventTitle: replacedWedding.eventTitle, setup: replacedSetup }, "reception");
    assert.equal(choice.card.id, receptionAsset.id, "Old ceremony link resolves to the ceremony's current library default");
    assert.equal(choice.title, "Reception");
    assert.equal(choice.target, "reception");
    choice = await resolveInvitationChoiceForEvent({ id: event.id, eventTitle: replacedWedding.eventTitle, setup: replacedSetup }, "reception-card-link");
    assert.equal(choice.card.id, receptionAsset.id);
    choice = await resolveInvitationChoiceForEvent({ id: event.id, eventTitle: replacedWedding.eventTitle, setup: replacedSetup }, "haldi");
    assert.equal(choice.card.id, overallAsset.id, "Cleared ceremony link falls back to the overall card");
    assert.equal(choice.title, "Haldi");
    choice = await resolveInvitationChoiceForEvent({ id: event.id, eventTitle: replacedWedding.eventTitle, setup: replacedSetup }, "haldi-extra-link");
    assert.equal(choice.card.id, extraAsset.id);
    assert.equal(choice.isDefault, false);

    // Removing the overall default without a replacement or explicit clearing is rejected.
    await assert.rejects(
      updateWedding(event.id, owner.id, {
        setup: replaced.setup,
        invitations: {
          items: [
            { id: "new-overall-id", linkKey: "new-overall-link", name: "Office friends", target: "overall", isDefault: false, assetId: overallAsset.id },
          ],
          clearedTargets: [],
        },
      }),
      /Choose one overall invitation as the default/
    );
    // Clearing the overall default is accepted only with explicit clearedTargets.
    const clearedOverall = await updateWedding(event.id, owner.id, {
      setup: replaced.setup,
      invitations: { items: [], clearedTargets: ["overall", "reception"] },
    });
    assert.equal(clearedOverall.setup.card, null);
    assert.equal(await prisma.invitationCard.count({ where: { weddingId: event.id } }), 0);

    // Photo-envelope events lock the overall invitation to the first couple photo.
    const photoEvent = await createWedding({
      ownerUserId: owner.id,
      eventType: "Wedding",
      eventTitle: "Photo Envelope Event",
      date: "2027-03-01",
      endDate: "2027-03-02",
      venue: "Udaipur",
    });
    const photoCover = await prisma.eventAsset.create({ data: { weddingId: photoEvent.id, name: "cover.jpg", mime: "image/jpeg", data: Buffer.from([9, 9]) } });
    const photoSecond = await prisma.eventAsset.create({ data: { weddingId: photoEvent.id, name: "second.jpg", mime: "image/jpeg", data: Buffer.from([8, 8]) } });
    await updateWedding(photoEvent.id, owner.id, {
      setup: { invitationDesign: "photo-envelope", groomName: "Rohan", brideName: "Isha", photos: [media(photoCover), media(photoSecond)], card: null, subEvents: [] },
    });
    const photoWedding = await prisma.wedding.findUniqueOrThrow({ where: { id: photoEvent.id } });
    const photoSetup = parseEventSetup(photoWedding.setupDetails);
    const photoLibrary = await getInvitationLibraryForEvent({ id: photoEvent.id, eventTitle: photoWedding.eventTitle, setup: photoSetup });
    assert.equal(photoLibrary.length, 1);
    assert.equal(photoLibrary[0].locked, true);
    assert.equal(photoLibrary[0].asset.id, photoCover.id);
    // Attempting to replace or remove the cover keeps the first photo and link.
    const forced = await updateWedding(photoEvent.id, owner.id, {
      setup: photoSetup,
      invitations: { items: [{ id: "overall", linkKey: "overall", name: "Cover", target: "overall", isDefault: true, assetId: photoSecond.id }], clearedTargets: [] },
    });
    assert.equal(forced.setup.photos[0].id, photoCover.id);
    assert.equal(invitationOptions({ eventTitle: forced.eventTitle, setup: forced.setup })[0].card.id, photoCover.id);
    assert.equal((await prisma.invitationCard.findFirstOrThrow({ where: { weddingId: photoEvent.id, linkKey: "overall" } })).assetId, photoCover.id);
    const secondPhotoEvent = await createWedding({ ownerUserId: owner.id, eventType: "Wedding", eventTitle: "Second Photo Event", date: "2027-04-01", endDate: "2027-04-02", venue: "Jaipur" });
    const secondCover = await prisma.eventAsset.create({ data: { weddingId: secondPhotoEvent.id, name: "second-cover.jpg", mime: "image/jpeg", data: Buffer.from([7, 7]) } });
    await updateWedding(secondPhotoEvent.id, owner.id, {
      setup: { invitationDesign: "photo-envelope", groomName: "Kabir", brideName: "Anya", photos: [media(secondCover)], subEvents: [] },
      invitations: { items: [{ id: "overall", linkKey: "overall", name: "Another cover", target: "overall", isDefault: true, assetId: secondCover.id }], clearedTargets: [] },
    });
    assert.equal(await prisma.invitationCard.count({ where: { linkKey: "overall", weddingId: { in: [photoEvent.id, secondPhotoEvent.id] } } }), 2, "Two events can independently save an overall invitation");
    await assert.rejects(updateWedding(secondPhotoEvent.id, owner.id, {
      invitations: { items: [{ id: "foreign-card", linkKey: "foreign-card", name: "Foreign asset", target: "overall", isDefault: true, assetId: photoCover.id }], clearedTargets: [] },
    }), /Upload the invitation file/, "Media from another event cannot be attached");

    // Organizer-only library API returns internal names; guests are refused.
    const organizerRoute = load("src/app/api/weddings/[id]/invitations/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => owner },
    });
    const organizerResponse = await organizerRoute.GET(new NextRequest(`https://memorica.example/api/weddings/${photoEvent.id}/invitations`), { params: { id: photoEvent.id } });
    assert.equal(organizerResponse.status, 200);
    assert.match(organizerResponse.headers.get("cache-control"), /private, no-store/);
    assert.equal((await organizerResponse.json()).items[0].name, "Cover");
    const guestRoute = load("src/app/api/weddings/[id]/invitations/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => guestUser },
    });
    assert.equal((await guestRoute.GET(new NextRequest(`https://memorica.example/api/weddings/${photoEvent.id}/invitations`), { params: { id: photoEvent.id } })).status, 403);
    const coadminRoute = load("src/app/api/weddings/[id]/invitations/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => coadmin },
    });
    assert.equal((await coadminRoute.GET(new NextRequest(`https://memorica.example/api/weddings/${event.id}/invitations`), { params: { id: event.id } })).status, 200);

    // Public invitation route exposes only derived public titles and card files.
    const publicRoute = load("src/lib/routes/invite/[slug]/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => null },
    });
    // Recreate one card after the clearing test so the public payload has data.
    await updateWedding(event.id, owner.id, {
      setup: replaced.setup,
      invitations: {
        items: [
          { id: "new-overall-id", linkKey: "new-overall-link", name: "Office friends", target: "overall", isDefault: true, assetId: replacementAsset.id },
          { id: "rec-custom", linkKey: "reception-card-link", name: "Reception invite", target: "reception", isDefault: true, assetId: receptionAsset.id },
          { id: "haldi-extra", linkKey: "haldi-extra-link", name: "Haldi backup", target: "haldi", isDefault: false, assetId: extraAsset.id },
        ],
        clearedTargets: ["haldi"],
      },
    });
    const publicResponse = await publicRoute.GET(
      new NextRequest(`https://memorica.example/api/invite/${event.slug}?invitation=reception`),
      { params: { slug: event.slug } }
    );
    assert.equal(publicResponse.status, 200);
    const publicData = await publicResponse.json();
    assert.equal(publicData.wedding.selectedInvitationKey, "reception");
    assert.equal(publicData.wedding.selectedInvitationTarget, "reception");
    assert.equal(publicData.wedding.selectedInvitationTitle, "Reception");
    assert.equal(publicData.wedding.selectedCard.id, receptionAsset.id);
    const publicJson = JSON.stringify(publicData);
    for (const internal of ["Office friends", "Reception invite", "Haldi backup"]) {
      assert(!publicJson.includes(internal), `Internal name leaked publicly: ${internal}`);
    }

    // A library-only (non-default) uploaded card still remains readable when
    // referenced by InvitationCard for a complete published event.
    const mediaRoute = load("src/lib/routes/media/route.ts", {
      "@/lib/auth": { getAuthenticatedUserFromCookies: async () => null },
    });
    assert.equal((await mediaRoute.read(extraAsset.id)).status, 200);
    const unreferenced = await makeAsset("unreferenced.jpg", "image/jpeg");
    assert.equal((await mediaRoute.read(unreferenced.id)).status, 404);

    // Preview normalization accepts library link keys with explicit target and
    // explicit unsaved card/title without leaking internal names.
    const preview = normalizeInvitationPreview({
      eventTitle: "Aarav Weds Diya",
      eventType: "Wedding",
      date: "2027-02-14",
      endDate: "2027-02-15",
      venue: "Jaipur",
      setup: { ...replaced.setup, groomName: "Aarav", brideName: "Diya" },
      selectedInvitationKey: "reception-card-link",
      selectedInvitationTarget: "reception",
      previewCard: media(receptionAsset),
      previewTitle: "Reception",
    });
    assert.equal(preview.previewCard.id, receptionAsset.id);
    assert.equal(preview.selectedInvitationTarget, "reception");
    assert.equal(preview.previewTitle, "Reception");

    await prisma.$disconnect();
    console.log("PASS: invitation library legacy derivation, internal-name privacy, stable links, default replacement/clearing, photo cover lock, public card selection, media attachment and preview model. No messages sent.");
  } finally {
    await database.cleanup();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
