const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");

const database = testDatabase("postpin");
const cache = new Map();
let currentUser = null;
const notificationsStarted = [];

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
    if (id === "@/lib/auth") {
      return { getAuthenticatedUserFromCookies: async () => currentUser };
    }
    if (id === "@/lib/whatsapp-post-dispatch") {
      return {
        startPostNotificationDelivery: (notification) => {
          notificationsStarted.push(notification);
          return false;
        },
      };
    }
    if (id === "@/lib/whatsapp" || id === "./whatsapp") {
      return {
        whatsappConfig: () => ({ token: "", phoneNumberId: "", version: "", template: "", updateTemplate: "", language: "en_US", origin: "https://memorica.example", missing: ["all"] }),
        sendWhatsAppInvitation: async () => { throw new Error("must not send"); },
        sendWhatsAppUpdateNotification: async () => { throw new Error("must not send"); },
        sendPayload: async () => { throw new Error("must not send"); },
        WhatsAppSendError: class extends Error {},
      };
    }
    if (id.startsWith("@/")) return load(path.resolve("src", id.slice(2) + ".ts"));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(name), id + ".ts"));
    return require(id);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  try {
    const { prisma } = load("src/lib/prisma.ts");
    const { createWedding, createEventUpdate, editEventUpdate } = load("src/lib/db.ts");
    const { getSocialHubData, setSocialPostPinned } = load("src/lib/social.ts");
    const socialRoute = load("src/app/api/weddings/[id]/social/route.ts");

    const owner = await prisma.user.create({ data: { name: "Owner", email: "pin-owner@example.com", googleSub: "pin-owner", onboardingCompleted: true } });
    const coadmin = await prisma.user.create({ data: { name: "Co-admin", email: "pin-coadmin@example.com", googleSub: "pin-coadmin", onboardingCompleted: true } });
    const outsider = await prisma.user.create({ data: { name: "Outsider", email: "pin-outsider@example.com", googleSub: "pin-outsider", onboardingCompleted: true } });
    const event = await createWedding({
      ownerUserId: owner.id, eventType: "Wedding", eventTitle: "Pin Test Wedding",
      date: "2027-04-10", endDate: "2027-04-11", venue: "Jaipur",
    });
    const otherEvent = await createWedding({
      ownerUserId: owner.id, eventType: "Wedding", eventTitle: "Other Pin Wedding",
      date: "2027-05-10", endDate: "2027-05-11", venue: "Udaipur",
    });
    await prisma.eventMembership.create({ data: { weddingId: event.id, userId: coadmin.id, role: "co_admin", membershipStatus: "active" } });

    const postA = await prisma.socialPost.create({
      data: { weddingId: event.id, authorUserId: owner.id, space: "social", status: "approved", content: "First approved post" },
    });
    const postB = await prisma.socialPost.create({
      data: { weddingId: event.id, authorUserId: coadmin.id, space: "social", status: "approved", content: "Second approved post" },
    });
    const pending = await prisma.socialPost.create({
      data: { weddingId: event.id, authorUserId: coadmin.id, space: "social", status: "pending", content: "Pending guest post" },
    });
    const otherPost = await prisma.socialPost.create({
      data: { weddingId: otherEvent.id, authorUserId: owner.id, space: "social", status: "approved", content: "Other event post" },
    });

    // Owner pins approved post A.
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postA.id, actorUserId: owner.id, pinned: true });
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postA.id } })).isPinned, true);

    // Pinning B replaces A: only one pinned social item per event.
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postB.id, actorUserId: owner.id, pinned: true });
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postB.id } })).isPinned, true);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postA.id } })).isPinned, false);

    // Feed puts the pinned item first.
    const hub = await getSocialHubData(event.id, owner.id);
    assert.equal(hub.posts[0].id, postB.id);
    assert.equal(hub.posts[0].isPinned, true);
    assert.equal(hub.posts.find((p) => p.id === postA.id).isPinned, false);

    // Co-admin may pin/unpin; guests/outsiders and cross-event posts are rejected.
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postA.id, actorUserId: coadmin.id, pinned: true });
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postA.id } })).isPinned, true);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postB.id } })).isPinned, false);
    await assert.rejects(
      setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postB.id, actorUserId: outsider.id, pinned: true }),
      /Forbidden/
    );
    await assert.rejects(
      setSocialPostPinned({ weddingIdOrSlug: event.id, postId: pending.id, actorUserId: owner.id, pinned: true }),
      /Post not found/
    );
    await assert.rejects(
      setSocialPostPinned({ weddingIdOrSlug: event.id, postId: otherPost.id, actorUserId: owner.id, pinned: true }),
      /Post not found/
    );
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: otherPost.id } })).isPinned, false);

    // Legacy timeline update pinning shares the same single-pin invariant and
    // mirrors to the linked social post.
    const update = await createEventUpdate({
      weddingId: event.id, authorUserId: owner.id, textContent: "Pinned announcement",
      category: "announcement", isPinned: true,
    });
    assert.equal(update.isPinned, true);
    assert.equal((await prisma.eventUpdate.findUniqueOrThrow({ where: { id: update.id } })).isPinned, true);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postA.id } })).isPinned, false, "Legacy announcement pin clears competing post pin");
    assert.equal((await prisma.eventUpdate.count({ where: { weddingId: event.id, isPinned: true } })), 1);
    const mirrored = await prisma.socialPost.findFirstOrThrow({ where: { weddingId: event.id, sourceUpdateId: update.id } });
    assert.equal(mirrored.isPinned, true);
    assert.equal((await prisma.socialPost.count({ where: { weddingId: event.id, space: "social", isPinned: true } })), 1);

    // Pinning an existing post clears the update's pin and mirrors isPinned.
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postB.id, actorUserId: owner.id, pinned: true });
    assert.equal((await prisma.eventUpdate.findUniqueOrThrow({ where: { id: update.id } })).isPinned, false);
    assert.equal((await prisma.socialPost.findFirstOrThrow({ where: { sourceUpdateId: update.id } })).isPinned, false);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postB.id } })).isPinned, true);

    // Update edit path also serializes pins and clears competitors.
    const edited = await editEventUpdate({
      weddingId: event.id, updateId: update.id, authorUserId: owner.id,
      textContent: "Pinned announcement edited", category: "announcement", isPinned: true,
    });
    assert.equal(edited.isPinned, true);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postB.id } })).isPinned, false);
    assert.equal((await prisma.eventUpdate.count({ where: { weddingId: event.id, isPinned: true } })), 1);
    assert.equal((await prisma.socialPost.findFirstOrThrow({ where: { sourceUpdateId: update.id } })).isPinned, true);

    // Unpin clears the post/update mirror.
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postA.id, actorUserId: owner.id, pinned: true });
    await setSocialPostPinned({ weddingIdOrSlug: event.id, postId: postA.id, actorUserId: owner.id, pinned: false });
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: postA.id } })).isPinned, false);
    assert.equal((await prisma.socialPost.count({ where: { weddingId: event.id, isPinned: true } })), 0);

    // HTTP route enforces organizer permission and never prepares notifications.
    const beforeNotifications = await prisma.whatsAppUpdateNotification.count();
    currentUser = owner;
    const response = await socialRoute.POST(
      new NextRequest(`https://memorica.example/api/weddings/${event.id}/social`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pin", postId: postA.id, notifyWhatsApp: true }),
      }),
      { params: { id: event.id } }
    );
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.posts[0].id, postA.id);
    assert.equal(payload.posts[0].isPinned, true);

    currentUser = outsider;
    const denied = await socialRoute.POST(
      new NextRequest(`https://memorica.example/api/weddings/${event.id}/social`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pin", postId: postB.id }),
      }),
      { params: { id: event.id } }
    );
    assert.equal(denied.status, 403);
    assert.match((await denied.json()).error, /Forbidden/);

    currentUser = owner;
    const unpinResponse = await socialRoute.POST(
      new NextRequest(`https://memorica.example/api/weddings/${event.id}/social`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unpin", postId: postA.id }),
      }),
      { params: { id: event.id } }
    );
    assert.equal(unpinResponse.status, 200);

    assert.equal(await prisma.whatsAppUpdateNotification.count(), beforeNotifications, "Pinning creates no notification records");
    assert.equal(notificationsStarted.length, 0, "Pinning dispatches no WhatsApp work");

    await prisma.$disconnect();
    console.log("PASS: organizer-only pin/unpin, single pinned item per event, mirrors timeline updates, clears competing pins, feed ordering, no notification records or dispatch. No messages sent.");
  } finally {
    await database.cleanup();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
