const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");

const database = testDatabase("invitationgroups");
const cache = new Map();
let viewer;
function load(file) {
  const location = path.resolve(file);
  if (cache.has(location)) return cache.get(location).exports;
  const mod = { exports: {} };
  cache.set(location, mod);
  const code = ts.transpileModule(fs.readFileSync(location, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  new Function("require", "module", "exports", code)(id => {
    if (id === "@/lib/auth") return { getAuthenticatedUserFromCookies: async () => viewer };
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
    const { createWedding, createEventUpdate } = load("src/lib/db.ts");
    const { submitSignedInRsvp } = load("src/lib/guest-rsvp.ts");
    const { listGuestApprovals, reviewGuestApprovals } = load("src/lib/guest-approvals.ts");
    const { createSocialPost, moderateSocialPost, getSocialHubData, addSocialComment, toggleSocialReaction } = load("src/lib/social.ts");
    const { preparePostNotificationIntents, prepareUpdateNotificationIntents } = load("src/lib/whatsapp-updates.ts");
    const media = load("src/lib/routes/media/route.ts");
    const updates = load("src/lib/routes/weddings/[id]/updates/route.ts");
    const accounts = await Promise.all(["host", "first", "second"].map((name, index) => prisma.user.create({
      data: { name, email: name + "@groups.example", googleSub: "groups-" + name, whatsappPhone: "+1202555010" + index },
    })));
    const [host, first, second] = accounts;
    const event = await createWedding({
      ownerUserId: host.id, eventType: "Wedding", eventTitle: "Group test",
      date: "2027-03-03", endDate: "2027-03-04", venue: "Test venue",
    });
    const asset = await prisma.eventAsset.create({ data: {
      weddingId: event.id, name: "card.jpg", mime: "image/jpeg", data: Buffer.from([255, 216, 255, 217]),
    } });
    await prisma.wedding.update({ where: { id: event.id }, data: { setupDetails: JSON.stringify({
      groomName: "Test Groom", brideName: "Test Bride",
      card: { id: asset.id, name: asset.name, mime: asset.mime },
      subEvents: [{ id: "haldi-test", name: "Haldi", from: "2027-03-03T09:00", to: "2027-03-03T12:00", remarks: "", useOverallInvitation: true }],
    }) } });
    const [family, friends] = await Promise.all(["Family", "Friends"].map(name => prisma.invitationCard.create({
      data: { weddingId: event.id, assetId: asset.id, name, linkKey: name === "Family" ? "overall" : "test-friends", isDefault: name === "Family" },
    })));
    const rsvp = (user, invitationKey) => submitSignedInRsvp(user.id, event.slug, {
      rsvpStatus: "yes", arrivalLater: true, whatsappOptIn: true, invitationKey,
    });
    const firstGuest = (await rsvp(first, family.id)).guest;
    const secondGuest = (await rsvp(second, friends.linkKey)).guest;
    const list = await listGuestApprovals(event.id, host.id);
    assert.equal(list.requests.find(row => row.id === firstGuest.id).rsvpInvitationName, "Family");
    assert.equal(list.requests.find(row => row.id === secondGuest.id).rsvpInvitationName, "Friends");
    assert.ok(list.requests.every(row => row.invitationGroupId === null));
    const review = { eventId: event.id, actorId: host.id, guestIds: [firstGuest.id, secondGuest.id], decision: "approve" };
    await assert.rejects(reviewGuestApprovals(review), /Choose an invitation group/);
    await reviewGuestApprovals({ ...review, groupsByGuest: { [firstGuest.id]: family.id, [secondGuest.id]: friends.id } });
    await rsvp(first, friends.linkKey);
    const returning = await prisma.guest.findUniqueOrThrow({ where: { id: firstGuest.id } });
    assert.equal(returning.rsvpInvitationCardId, friends.id);
    assert.equal(returning.invitationGroupId, family.id);

    const image = await prisma.eventAsset.create({ data: {
      weddingId: event.id, name: "private.jpg", mime: "image/jpeg", scope: "social",
      socialUploaderId: host.id, data: Buffer.from([255, 216, 255, 217]),
    } });
    const postInput = { weddingIdOrSlug: event.id, space: "social", content: "Family-only post" };
    await assert.rejects(createSocialPost({ ...postInput, authorUserId: host.id }), /Choose an invitation group/);
    const post = await createSocialPost({ ...postInput, authorUserId: host.id, invitationGroupId: family.id, mediaAssetId: image.id });
    const announcement = await createEventUpdate({
      weddingId: event.id, authorUserId: host.id, invitationGroupId: friends.id, textContent: "Friends-only announcement",
    });
    const friendsFeed = await getSocialHubData(event.id, second.id, { focusPostId: post.id });
    assert.deepEqual(friendsFeed.posts.map(row => row.content), [announcement.textContent]);
    assert.deepEqual(friendsFeed.invitationGroups, []);
    assert.equal(friendsFeed.postingGroupName, null);
    assert.deepEqual(friendsFeed.subEvents, []);
    assert.deepEqual(
      (await getSocialHubData(event.id, second.id, { subEventId: "haldi-test" })).posts.map(row => row.content),
      friendsFeed.posts.map(row => row.content),
      "Guests always receive the complete feed rather than a ceremony-filtered view",
    );
    assert.deepEqual((await getSocialHubData(event.id, first.id)).posts.map(row => row.id), [post.id]);
    assert.equal((await getSocialHubData(event.id, host.id)).posts.length, 2);
    await assert.rejects(
      addSocialComment({ weddingIdOrSlug: event.id, postId: post.id, authorUserId: second.id, content: "Hidden" }),
      /Post not found/,
    );
    await assert.rejects(
      toggleSocialReaction({ weddingIdOrSlug: event.id, postId: post.id, userId: second.id, emoji: "like" }),
      /Post not found/,
    );
    viewer = second;
    assert.equal((await media.read(image.id, undefined, true)).status, 404);
    viewer = first;
    assert.equal((await media.read(image.id, undefined, true)).status, 200);
    const response = await updates.GET(new NextRequest("https://memorica.example/api/weddings/" + event.id + "/updates"), {
      params: { id: event.id },
    });
    assert.deepEqual((await response.json()).updates, []);

    const selection = await preparePostNotificationIntents({ wedding: event, postId: post.id, requested: true });
    assert.equal(selection.eligibleCount, 1);
    const intents = await prisma.whatsAppUpdateNotification.findMany({ where: { postId: post.id } });
    assert.deepEqual(intents.map(row => row.guestId), [firstGuest.id]);

    const { ALL_INVITATION_GROUPS } = load("src/lib/types.ts");
    const allPost = await createSocialPost({
      ...postInput, authorUserId: host.id, invitationGroupId: ALL_INVITATION_GROUPS, content: "Post for all groups",
    });
    const allAnnouncement = await createEventUpdate({
      weddingId: event.id, authorUserId: host.id, invitationGroupId: ALL_INVITATION_GROUPS,
      category: "announcement", textContent: "Announcement for all groups",
    });
    const allAnnouncementPost = await prisma.socialPost.findFirstOrThrow({
      where: { weddingId: event.id, sourceUpdateId: allAnnouncement.id },
    });
    for (const [guest, privateTitle] of [[first, postInput.content], [second, announcement.textContent]]) {
      const feed = await getSocialHubData(event.id, guest.id);
      assert.deepEqual(feed.posts.map(row => row.content).sort(),
        [allPost.content, allAnnouncement.textContent, privateTitle].sort());
    }

    const groupContents = async (user, previewGroupId) =>
      (await getSocialHubData(event.id, user.id, { previewGroupId })).posts.map(row => row.content).sort();
    assert.deepEqual(await groupContents(host, family.id),
      [allPost.content, allAnnouncement.textContent, post.content].sort());
    assert.deepEqual(await groupContents(host, friends.id),
      [allPost.content, allAnnouncement.textContent, announcement.textContent].sort());
    assert.deepEqual(await groupContents(host),
      [allPost.content, allAnnouncement.textContent, post.content, announcement.textContent].sort());
    assert.deepEqual(await groupContents(first, friends.id), await groupContents(first),
      "A guest cannot change their feed permissions using the organizer preview filter");

    const allRecipients = [firstGuest.id, secondGuest.id].sort();
    const allPostIntents = await preparePostNotificationIntents({
      wedding: event, postId: allPost.id, requested: true,
    });
    assert.equal(allPostIntents.eligibleCount, 2);
    const allAnnouncementIntents = await prepareUpdateNotificationIntents({
      wedding: event, update: allAnnouncement, requested: true,
    });
    assert.equal(allAnnouncementIntents.eligibleCount, 2);
    for (const postId of [allPost.id, allAnnouncementPost.id]) {
      const notifications = await prisma.whatsAppUpdateNotification.findMany({ where: { postId } });
      assert.deepEqual(notifications.map(row => row.guestId).sort(), allRecipients);
    }

    const guestPost = { ...postInput, authorUserId: first.id, content: "My post" };
    await assert.rejects(createSocialPost({ ...guestPost, invitationGroupId: ALL_INVITATION_GROUPS }), /only post to your invitation group/);
    await assert.rejects(createSocialPost({ ...guestPost, invitationGroupId: friends.id }), /only post to your invitation group/);
    const submitted = await createSocialPost(guestPost);
    assert.equal(submitted.status, "pending");
    const hostFeed = await getSocialHubData(event.id, host.id);
    assert.equal(hostFeed.pendingPosts[0].invitationGroupName, "Family");
    assert.equal(hostFeed.pendingPosts[0].invitationGroupId, family.id);
    const approvePost = { weddingIdOrSlug: event.id, postId: submitted.id, actorUserId: host.id, decision: "approve" };
    await assert.rejects(moderateSocialPost(approvePost), /Confirm the guest’s invitation group/);
    await assert.rejects(moderateSocialPost({ ...approvePost, invitationGroupId: friends.id }), /Confirm the guest’s invitation group/);
    const confirmable = await createSocialPost({ ...guestPost, content: "Ready to approve" });
    await moderateSocialPost({ ...approvePost, postId: confirmable.id, invitationGroupId: family.id });
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: confirmable.id } })).status, "approved");
    await reviewGuestApprovals({
      ...review, guestIds: [firstGuest.id], decision: "assign_group", groupsByGuest: { [firstGuest.id]: friends.id },
    });
    await assert.rejects(moderateSocialPost(approvePost), /group has changed/);
    assert.equal((await prisma.socialPost.findUniqueOrThrow({ where: { id: submitted.id } })).status, "pending");
    await prisma.wedding.delete({ where: { id: event.id } });
    console.log("Invitation groups passed: card attribution, explicit approval, grouped updates and posts, media, interactions, recipient scope and moderation.");
  } finally {
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
