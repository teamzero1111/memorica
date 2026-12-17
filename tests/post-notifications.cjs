const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");

const database = testDatabase("postnotify");
const cache = new Map();
let currentUser = null;
const sends = [];
const immediatePreparations = [];
const whatsappMock = {
  whatsappConfig: () => ({
    token: "synthetic-test-token",
    phoneNumberId: "synthetic-sender",
    version: "v25.0",
    template: "memorica_event_invitation",
    updateTemplate: "",
    updateTemplateValid: false,
    language: "en_US",
    origin: "https://memorica.example",
    missing: ["approved invitation template"],
  }),
  sendWhatsAppUpdateNotification: async (payload) => {
    sends.push({ kind: "update", payload });
    return "wamid.must-not-send";
  },
  sendPayload: async (payload) => {
    sends.push({ kind: "payload", payload });
    return "wamid.must-not-send";
  },
  WhatsAppSendError: class extends Error {},
};

function load(file) {
  const name = path.resolve(file);
  if (cache.has(name)) return cache.get(name).exports;
  const mod = { exports: {} };
  cache.set(name, mod);
  const code = ts.transpileModule(fs.readFileSync(name, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  new Function("require", "module", "exports", code)((id) => {
    if (id === "@/lib/whatsapp-post-dispatch") return { startPostNotificationDelivery: notification => { immediatePreparations.push({ ...notification }); return false; } };
    if (id === "./whatsapp" || id === "@/lib/whatsapp") return whatsappMock;
    if (id === "@/lib/auth") {
      return { getAuthenticatedUserFromCookies: async () => currentUser };
    }
    if (id.startsWith("@/")) return load(path.resolve("src", id.slice(2) + ".ts"));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(name), id + ".ts"));
    return require(id);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  const { prisma } = load("src/lib/prisma.ts");
  try {
    process.env.WHATSAPP_UPDATE_TEMPLATE = "";
    delete process.env.WHATSAPP_UPDATE_TEMPLATE;
    process.env.WHATSAPP_TEMPLATE_LANGUAGE = "en_US";

    const { createWedding, mapWeddingToDTO } = load("src/lib/db.ts");
    const { normalizeEventSetup } = load("src/lib/event-setup.ts");
    const {
      getEligibleUpdateRecipients,
      preparePostNotificationIntents,
      notificationKindForUpdateCategory,
    } = load("src/lib/whatsapp-updates.ts");
    const { postPath } = load("src/lib/post-links.ts");
    const { safeReturnTo } = load("src/lib/google-oauth.ts");
    const { getSocialHubData } = load("src/lib/social.ts");
    const socialRoute = load("src/app/api/weddings/[id]/social/route.ts");
    const updatesRoute = load("src/lib/routes/weddings/[id]/updates/route.ts");

    const owner = await prisma.user.create({
      data: {
        name: "Owner",
        email: "post-notify-owner@example.com",
        googleSub: "post-notify-owner",
        whatsappPhone: "+919876545000",
        whatsappConsentAt: new Date(),
      },
    });
    const event = await createWedding({
      ownerUserId: owner.id,
      eventType: "Wedding",
      eventTitle: "Notification test wedding",
      date: "2027-03-14",
      endDate: "2027-03-15",
      venue: "Test venue",
    });
    const card = await prisma.eventAsset.create({
      data: {
        weddingId: event.id,
        name: "card.jpg",
        mime: "image/jpeg",
        data: Buffer.from([255, 216, 255, 217]),
      },
    });
    await prisma.wedding.update({
      where: { id: event.id },
      data: {
        setupDetails: JSON.stringify(
          normalizeEventSetup({
            groomName: "Test Groom",
            brideName: "Test Bride",
            card: { id: card.id, name: card.name, mime: card.mime },
          })
        ),
      },
    });

    const addGuest = async (
      label,
      {
        phone,
        accountStatus = "verified",
        accountPhone = phone,
        rsvpStatus = "yes",
        accessStatus = "approved",
        membershipStatus = "active",
        guestConsent = true,
        consentPhone = phone,
      }
    ) => {
      const user = await prisma.user.create({
        data: {
          name: label,
          email: label.toLowerCase() + "@notify.example.com",
          googleSub: "notify-" + label,
          whatsappPhone: accountPhone,
          whatsappConsentAt: new Date(),
          accountStatus,
        },
      });
      const guest = await prisma.guest.create({
        data: {
          weddingId: event.id,
          name: label,
          phone,
          linkedUserId: user.id,
          inviteToken: "notify-" + label,
          rsvpStatus,
          accessStatus,
          rsvpUpdatedAt: new Date(),
          whatsappConsentAt: guestConsent ? new Date() : null,
          whatsappConsentPhone: guestConsent ? consentPhone : null,
        },
      });
      if (membershipStatus) {
        await prisma.eventMembership.create({
          data: {
            weddingId: event.id,
            userId: user.id,
            role: "guest",
            membershipStatus,
            linkedGuestId: guest.id,
          },
        });
      }
      return { user, guest };
    };

    const asha = await addGuest("Asha", { phone: "+919876545001" });
    const ravi = await addGuest("Ravi", { phone: "+919876545002" });
    await addGuest("MaybeGuest", {
      phone: "+919876545003",
      rsvpStatus: "maybe",
    });
    await addGuest("PendingAccess", {
      phone: "+919876545004",
      accessStatus: "pending",
    });
    await addGuest("DeclinedAccess", {
      phone: "+919876545005",
      accessStatus: "declined",
    });
    await addGuest("RevokedAccess", {
      phone: "+919876545006",
      accessStatus: "revoked",
    });
    await addGuest("NoGuestConsent", {
      phone: "+919876545007",
      guestConsent: false,
    });
    await addGuest("OtherConsentNumber", {
      phone: "+919876545008",
      consentPhone: "+919876545099",
    });
    await addGuest("AccountPhoneChanged", {
      phone: "+919876545009",
      accountPhone: "+919876545098",
    });
    const optedOut = await addGuest("OptedOut", {
      phone: "+919876545010",
    });
    await addGuest("UnverifiedAccount", {
      phone: "+919876545011",
      accountStatus: "pending",
    });
    await addGuest("RevokedMembership", {
      phone: "+919876545012",
      membershipStatus: "revoked",
    });
    await prisma.whatsAppRecipientState.create({
      data: {
        senderPhoneNumberId: "synthetic-sender",
        recipient: optedOut.user.whatsappPhone,
        optedOut: true,
      },
    });

    // An older duplicate Yes must not override the account's chosen No record.
    const duplicateUser = await prisma.user.create({
      data: {
        name: "Duplicate User",
        email: "duplicate@notify.example.com",
        googleSub: "notify-duplicate",
        whatsappPhone: "+919876545013",
        whatsappConsentAt: new Date(),
      },
    });
    const primaryGuest = await prisma.guest.create({
      data: {
        weddingId: event.id,
        name: "DuplicatePrimaryNo",
        phone: duplicateUser.whatsappPhone,
        linkedUserId: duplicateUser.id,
        inviteToken: "notify-duplicate-primary",
        rsvpStatus: "no",
        accessStatus: "approved",
        rsvpUpdatedAt: new Date(),
        whatsappConsentAt: new Date(),
        whatsappConsentPhone: duplicateUser.whatsappPhone,
      },
    });
    await prisma.guest.create({
      data: {
        weddingId: event.id,
        name: "DuplicateOldYes",
        phone: duplicateUser.whatsappPhone,
        linkedUserId: duplicateUser.id,
        inviteToken: "notify-duplicate-old",
        rsvpStatus: "yes",
        accessStatus: "approved",
        rsvpUpdatedAt: new Date(0),
        whatsappConsentAt: new Date(),
        whatsappConsentPhone: duplicateUser.whatsappPhone,
      },
    });
    await prisma.eventMembership.create({
      data: {
        weddingId: event.id,
        userId: duplicateUser.id,
        role: "guest",
        membershipStatus: "active",
        linkedGuestId: primaryGuest.id,
      },
    });

    const wedding = mapWeddingToDTO(
      await prisma.wedding.findUnique({ where: { id: event.id } })
    );
    const eligible = await getEligibleUpdateRecipients(wedding);
    assert.deepEqual(
      eligible.map((row) => row.name).sort(),
      ["Asha", "Ravi"],
      "Only verified, canonical, Yes, approved, explicitly consented, non-opted-out guests are eligible"
    );
    const hub = await getSocialHubData(event.id, owner.id);
    assert.equal(hub.broadcast.eligibleCount, 2);
    assert.equal(hub.broadcast.recipientCount, 2);
    assert.equal(hub.broadcast.deliveryEnabled, false);

    assert.equal(
      safeReturnTo(postPath(event.slug, "post123")),
      `/events/${event.slug}/posts/post123`,
      "Stable post link survives sign-in return validation"
    );
    assert.equal(notificationKindForUpdateCategory("schedule"), "host_update");
    assert.equal(notificationKindForUpdateCategory("logistics"), "host_update");
    assert.equal(notificationKindForUpdateCategory("announcement"), "general_post");
    assert.equal(notificationKindForUpdateCategory(null), "general_post");

    const postToSocial = (body) =>
      socialRoute.POST(
        new NextRequest(
          `https://memorica.example/api/weddings/${event.id}/social`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        ),
        { params: { id: event.id } }
      );

    // Direct host post without the checkbox prepares nothing.
    currentUser = owner;
    let response = await postToSocial({
      kind: "moment",
      content: "No notify direct post",
    });
    assert.equal(response.status, 201);
    let data = await response.json();
    assert.equal(data.notification, undefined);
    assert.equal(await prisma.whatsAppUpdateNotification.count(), 0);

    // Direct host post with the checkbox prepares one durable general-post intent per eligible guest.
    response = await postToSocial({
      kind: "moment",
      content: "Notify direct post",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    data = await response.json();
    const directPost = await prisma.socialPost.findFirstOrThrow({
      where: { weddingId: event.id, content: "Notify direct post" },
    });
    assert.equal(data.notification.status, "prepared");
    assert.equal(data.notification.kind, "general_post");
    assert.equal(data.notification.eligibleCount, 2);
    assert.equal(data.notification.preparedCount, 2);
    assert.equal(immediatePreparations.at(-1).postId, data.notification.postId);
    assert.equal(data.notification.deliveryEnabled, false);
    assert.equal(
      data.notification.targetPath,
      `/events/${event.slug}/posts/${directPost.id}`
    );
    let intents = await prisma.whatsAppUpdateNotification.findMany({
      where: { postId: directPost.id },
      orderBy: { recipient: "asc" },
    });
    assert.equal(intents.length, 2);
    assert.deepEqual(intents.map((row) => row.recipient).sort(), [
      "+919876545001",
      "+919876545002",
    ]);
    for (const intent of intents) {
      assert.equal(intent.status, "prepared");
      assert.equal(intent.kind, "general_post");
      assert.equal(intent.templateName, null, "General posts require a separate approved template");
      assert.equal(intent.templateLanguage, null);
      assert.equal(intent.updateId, null);
      assert.equal(intent.postId, directPost.id);
      assert.equal(intent.targetPath, `/events/${event.slug}/posts/${directPost.id}`);
      assert.ok(intent.consentAt instanceof Date);
    }
    assert.equal(sends.length, 0, "Preparing intents never sends WhatsApp messages");

    // Informational direct posts may use the approved event-detail template.
    response = await postToSocial({kind: "moment", content: "Please wear emerald for the ceremony", notifyWhatsApp: true, eventInformationUpdate: true});
    assert.equal(response.status, 201);
    data = await response.json();
    assert.equal(data.notification.kind, "host_update");
    assert.equal(data.notification.preparedCount, 2);
    assert.equal(immediatePreparations.at(-1).postId, data.notification.postId);
    assert.equal(sends.length, 0, "Publishing never calls the provider");

    // Calling preparation again for the same post is idempotent.
    const repeated = await preparePostNotificationIntents({
      wedding,
      postId: directPost.id,
      requested: true,
    });
    assert.equal(repeated.status, "prepared");
    assert.equal(repeated.eligibleCount, 2);
    assert.equal(repeated.preparedCount, 0);
    assert.equal(
      await prisma.whatsAppUpdateNotification.count({ where: { postId: directPost.id } }),
      2
    );

    // Guest posts, moderation, comments, reactions and edits never prepare intents.
    const dispatchesBeforeGuest = immediatePreparations.length;
    currentUser = asha.user;
    response = await postToSocial({
      kind: "wish",
      content: "Guest post with notify flag",
      notifyWhatsApp: true,
      eventInformationUpdate: true,
    });
    assert.equal(response.status, 201);
    data = await response.json();
    assert.equal(data.notification, undefined);
    const guestPost = await prisma.socialPost.findFirstOrThrow({
      where: { weddingId: event.id, content: "Guest post with notify flag" },
    });
    assert.equal(guestPost.status, "pending");
    assert.equal(
      await prisma.whatsAppUpdateNotification.count({ where: { postId: guestPost.id } }),
      0
    );

    currentUser = owner;
    response = await postToSocial({
      action: "moderate",
      postId: guestPost.id,
      decision: "approve",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    assert.equal(
      await prisma.whatsAppUpdateNotification.count({ where: { postId: guestPost.id } }),
      0
    );

    assert.equal(immediatePreparations.length, dispatchesBeforeGuest, "Guest posts and moderation never start delivery");
    const totalBeforeEngagement = await prisma.whatsAppUpdateNotification.count();
    const dispatchesBeforeEngagement = immediatePreparations.length;
    response = await postToSocial({
      action: "comment",
      postId: directPost.id,
      content: "Nice post",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    response = await postToSocial({
      action: "react",
      postId: directPost.id,
      emoji: "heart",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    assert.equal(await prisma.whatsAppUpdateNotification.count(), totalBeforeEngagement);
    assert.equal(immediatePreparations.length, dispatchesBeforeEngagement, "Comments and reactions never start delivery");

    const postUpdate = (body) =>
      updatesRoute.POST(
        new NextRequest(
          `https://memorica.example/api/weddings/${event.id}/updates`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        ),
        { params: { id: event.id } }
      );

    const clip = await prisma.eventAsset.create({
      data: { weddingId: event.id, name: "announcement.mp4", mime: "video/mp4", scope: "social", data: Buffer.from("fixture") },
    });
    response = await postUpdate({ mediaAssetId: clip.id, notifyWhatsApp: false });
    assert.equal(response.status, 201, "An organizer can publish a media-only announcement");
    data = await response.json();
    assert.equal(data.notification.status, "not_requested", "Clearing the checkbox suppresses WhatsApp");
    const mirrored = await prisma.socialPost.findFirst({ where: { sourceUpdateId: data.update.id } });
    assert.equal(mirrored.kind, "announcement");
    assert.equal(mirrored.mediaAssetId, clip.id);
    response = await postUpdate({ textContent: "Invalid attachment", mediaAssetId: "missing" });
    assert.equal(response.status, 400);

    // Announcement without the checkbox prepares nothing.
    response = await postUpdate({
      textContent: "Announcement without notification",
      category: "announcement",
    });
    assert.equal(response.status, 201);
    data = await response.json();
    assert.equal(data.notification.status, "not_requested");
    const noNotifyUpdateId = data.update.id;
    assert.equal(
      await prisma.whatsAppUpdateNotification.count({ where: { updateId: noNotifyUpdateId } }),
      0
    );

    // Schedule announcements map to the host-update template category and link to the mirrored post.
    response = await postUpdate({
      textContent: "Venue timing changed",
      category: "schedule",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    data = await response.json();
    const scheduleUpdateId = data.update.id;
    const schedulePost = await prisma.socialPost.findFirstOrThrow({
      where: { sourceUpdateId: scheduleUpdateId },
    });
    assert.equal(data.notification.status, "prepared");
    assert.equal(data.notification.kind, "host_update");
    assert.equal(data.notification.eligibleCount, 2);
    assert.equal(data.notification.preparedCount, 2);
    assert.equal(immediatePreparations.at(-1).postId, data.notification.postId);
    assert.equal(data.notification.deliveryEnabled, false);
    assert.equal(
      data.notification.targetPath,
      `/events/${event.slug}/posts/${schedulePost.id}`
    );
    const scheduleIntents = await prisma.whatsAppUpdateNotification.findMany({
      where: { updateId: scheduleUpdateId },
    });
    assert.equal(scheduleIntents.length, 2);
    for (const intent of scheduleIntents) {
      assert.equal(intent.status, "prepared");
      assert.equal(intent.kind, "host_update");
      assert.equal(intent.templateName, "memorica_wedding_host_update");
      assert.equal(intent.templateLanguage, "en_US");
      assert.equal(intent.postId, schedulePost.id);
      assert.equal(intent.targetPath, `/events/${event.slug}/posts/${schedulePost.id}`);
    }

    // Regular announcement category is a general post and must not use the host-update template.
    response = await postUpdate({
      textContent: "Generic celebratory announcement",
      category: "announcement",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    data = await response.json();
    const generalUpdateId = data.update.id;
    assert.equal(data.notification.kind, "general_post");
    const generalIntents = await prisma.whatsAppUpdateNotification.findMany({
      where: { updateId: generalUpdateId },
    });
    assert.equal(generalIntents.length, 2);
    assert.ok(generalIntents.every((row) => row.templateName === null));
    assert.ok(generalIntents.every((row) => row.kind === "general_post"));

    // Informational announcements are not restricted to schedule/venue categories.
    response = await postUpdate({textContent: "Ceremony dress code is emerald", category: "announcement", notifyWhatsApp: true, eventInformationUpdate: true});
    assert.equal(response.status, 201);
    data = await response.json();
    assert.equal(data.notification.kind, "host_update");
    assert.equal(data.notification.preparedCount, 2);
    assert.equal(immediatePreparations.at(-1).postId, data.notification.postId);
    assert.equal(sends.length, 0);

    // Editing an update never creates or changes notification intents.
    const totalBeforeEdit = await prisma.whatsAppUpdateNotification.count();
    response = await updatesRoute.PATCH(
      new NextRequest(
        `https://memorica.example/api/weddings/${event.id}/updates`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            updateId: scheduleUpdateId,
            textContent: "Venue timing changed again",
            category: "logistics",
            notifyWhatsApp: true,
          }),
        }
      ),
      { params: { id: event.id } }
    );
    assert.equal(response.status, 200);
    assert.equal(await prisma.whatsAppUpdateNotification.count(), totalBeforeEdit);

    // Notification preparation failures never roll back a published post or update.
    const originalCreateMany = prisma.whatsAppUpdateNotification.createMany.bind(
      prisma.whatsAppUpdateNotification
    );
    prisma.whatsAppUpdateNotification.createMany = async () => {
      throw new Error("simulated notification preparation outage");
    };
    try {
      response = await postUpdate({
        textContent: "Published during notification outage",
        category: "announcement",
        notifyWhatsApp: true,
      });
      assert.equal(response.status, 201);
      data = await response.json();
      assert.equal(data.notification.status, "error");
      const outageUpdate = await prisma.eventUpdate.findUniqueOrThrow({
        where: { id: data.update.id },
      });
      assert.equal(outageUpdate.publicationStatus, "published");
      assert.equal(
        await prisma.whatsAppUpdateNotification.count({ where: { updateId: outageUpdate.id } }),
        0
      );
      response = await postToSocial({
        kind: "moment",
        content: "Direct post during notification outage",
        notifyWhatsApp: true,
      });
      assert.equal(response.status, 201);
      data = await response.json();
      assert.equal(data.notification.status, "error");
      assert.ok(
        await prisma.socialPost.findFirst({
          where: { weddingId: event.id, content: "Direct post during notification outage" },
        })
      );
    } finally {
      prisma.whatsAppUpdateNotification.createMany = originalCreateMany;
    }

    // No eligible recipients returns an honest zero-count result.
    await prisma.guest.updateMany({
      where: { id: { in: [asha.guest.id, ravi.guest.id] } },
      data: { rsvpStatus: "maybe" },
    });
    response = await postToSocial({
      kind: "moment",
      content: "No eligible recipients post",
      notifyWhatsApp: true,
    });
    assert.equal(response.status, 201);
    data = await response.json();
    assert.equal(data.notification.status, "no_eligible_recipients");
    assert.equal(data.notification.eligibleCount, 0);
    assert.equal(data.notification.preparedCount, 0);
    const noRecipientsPost = await prisma.socialPost.findFirstOrThrow({
      where: { weddingId: event.id, content: "No eligible recipients post" },
    });
    assert.equal(
      await prisma.whatsAppUpdateNotification.count({ where: { postId: noRecipientsPost.id } }),
      0
    );

    // Older linked posts outside the latest 80 feed entries are still loaded
    // by their stable post id, both in the hub data and the feed API.
    const olderPost = await prisma.socialPost.create({
      data: {
        weddingId: event.id,
        authorUserId: owner.id,
        space: "social",
        kind: "moment",
        content: "Older linked post outside feed window",
        status: "approved",
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    });
    await prisma.socialPost.createMany({
      data: Array.from({ length: 85 }, (_, index) => ({
        weddingId: event.id,
        authorUserId: owner.id,
        space: "social",
        kind: "moment",
        content: "Bulk feed post " + index,
        status: "approved",
        createdAt: new Date(Date.now() + (index + 1) * 1000),
      })),
    });
    const defaultHub = await getSocialHubData(event.id, owner.id);
    assert.equal(
      defaultHub.posts.some((post) => post.id === olderPost.id),
      false,
      "Older post is outside the default latest-80 feed"
    );
    const focusedHub = await getSocialHubData(event.id, owner.id, {
      focusPostId: olderPost.id,
    });
    assert.equal(focusedHub.posts[0].id, olderPost.id, "Focused older post is prepended to the feed");
    assert.equal(focusedHub.posts.length, 81);
    currentUser = owner;
    const focusedResponse = await socialRoute.GET(
      new NextRequest(
        `https://memorica.example/api/weddings/${event.id}/social?postId=${olderPost.id}`
      ),
      { params: { id: event.id } }
    );
    assert.equal(focusedResponse.status, 200);
    const focusedData = await focusedResponse.json();
    assert.equal(focusedData.posts[0].id, olderPost.id);

    assert.equal(sends.length, 0, "No live WhatsApp transport call was made");
    console.log(
      "PASS: recipient counts and intent preparation share strict eligibility; host opt-in prepares idempotent prepared intents only after publish; general posts stay on a null template; host updates use the host-update kind; guest posts, moderation, reactions, comments and edits never trigger; stable post links, older-post focus loading and publish failure isolation hold. No messages sent."
    );
  } finally {
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
