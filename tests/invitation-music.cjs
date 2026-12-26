const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");

const mem = new Map();
let authorized;
let metadata;
let headError;
const mock = {
  "@vercel/blob": {
    BlobNotFoundError: class extends Error {},
    head: async () => {
      if (headError) throw headError;
      return metadata;
    },
  },
  "@vercel/blob/client": {
    generateClientTokenFromReadWriteToken: async (options) => {
      authorized = options;
      return "synthetic-client-token";
    },
  },
  "@/lib/prisma": {
    prisma: {
      eventAsset: {
        upsert: async ({ where, create }) => {
          if (!mem.has(where.id)) mem.set(where.id, create);
          return mem.get(where.id);
        },
      },
    },
  },
  "@/lib/auth": { getAuthenticatedUserFromCookies: async () => mock.authUser },
  "@/lib/db": { getWeddingAccess: async () => mock.access },
};

function load(relative) {
  const file = path.resolve(__dirname, "..", relative);
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const result = { exports: {} };
  new Function("require", "module", "exports", code)((name) => {
    if (name in mock) return mock[name];
    if (name === "./prisma") return mock["@/lib/prisma"];

    if (name.startsWith("@/")) return load("src/" + name.slice(2) + ".ts");
    if (name.startsWith(".")) return load(path.join(path.dirname(relative), name + ".ts"));
    return require(name);
  }, result, result.exports);
  return result.exports;
}

const music = load("src/lib/invitation-music.ts");
const setupModule = load("src/lib/event-setup.ts");
const { detectMediaMime } = load("src/lib/storage.ts");
const blob = load("src/lib/invitation-video-blob.ts");
const musicRoute = load("src/app/api/weddings/[id]/invitation-music/route.ts");

const size = 20 * 1024 * 1024;
const example = "https://demo.private.blob.vercel-storage.com";
const serverToken = "synthetic-server-token";
const id3Bytes = Buffer.concat([
  Buffer.from("ID3"),
  Buffer.from([4, 0, 0, 0, 0, 0, 0]),
  Buffer.from([0xff, 0xfb, 0x50, 0x00]),
]);
const signature = Buffer.alloc(32);
id3Bytes.copy(signature);
const oldFetch = global.fetch;

function assertMp3Rejected(setup) {
  assert.throws(() => setupModule.normalizeEventSetup(setup), /music|mp3|song|uploaded media/i);
}

function jsonRequest(url, method, body) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function main() {
  // 1. Built-in catalog helpers and shipped MP3 files
  assert.ok(music.BUILTIN_MUSIC_TRACKS.length >= 5);
  assert.equal(new Set(music.BUILTIN_MUSIC_TRACKS.map((track) => track.id)).size, music.BUILTIN_MUSIC_TRACKS.length);
  for (const track of music.BUILTIN_MUSIC_TRACKS) {
    assert.ok(track.durationSeconds > 0);
    assert.equal(track.file, `/music/${track.id}.mp3`);
    const file = path.resolve(__dirname, "..", "public", track.file.slice(1));
    const bytes = fs.readFileSync(file);
    assert.ok(bytes.length > 1000 && bytes.length < music.MAX_UPLOADED_INVITATION_MUSIC_BYTES);
    assert.equal(detectMediaMime(bytes), "audio/mpeg");
  }
  assert.equal(music.builtinMusicTrack("saffron-sunrise")?.title, "Saffron Sunrise");
  assert.equal(music.builtinMusicTrack("missing-track"), null);
  assert.equal(music.builtinMusicTrack(null), null);
  assert.equal(music.MUSIC_FILE_ACCEPT, "audio/mpeg,.mp3");
  assert.equal(music.isInvitationMusicMime("audio/mpeg"), true);
  assert.equal(music.isInvitationMusicMime("audio/mp3"), false);
  assert.equal(music.isInvitationMusicFile({ type: "audio/mpeg", name: "song.mp3" }), true);
  assert.equal(music.isInvitationMusicFile({ type: "", name: "SONG.MP3" }), true);
  assert.equal(music.isInvitationMusicFile({ type: "audio/wav", name: "song.wav" }), false);

  // 2. MP3 detection accepts ID3 and MPEG audio frames, rejects ADTS/random data
  assert.equal(detectMediaMime(id3Bytes), "audio/mpeg");
  assert.equal(detectMediaMime(Buffer.from([0xff, 0xfb, 0x50, 0x80, 0x00, 0x00])), "audio/mpeg");
  assert.equal(detectMediaMime(Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x00, 0x00])), null);
  assert.equal(detectMediaMime(Buffer.from([0xff, 0xeb, 0x50, 0x80, 0x00, 0x00])), null);
  assert.equal(detectMediaMime(Buffer.from("not audio")), null);
  const fakeId3 = Buffer.alloc(12);
  fakeId3.write("ID3", 0, "ascii");
  fakeId3[3] = 1;
  assert.equal(detectMediaMime(fakeId3), null);

  // 3. Source and playback window helpers
  const libraryMusic = {
    source: "library",
    trackId: "mehndi-glow",
    asset: null,
    startSeconds: 6,
    clipSeconds: 18,
    loop: true,
  };
  const uploadMusic = {
    source: "upload",
    trackId: null,
    asset: { id: "abc123", name: "Sangeet.mp3", mime: "audio/mpeg" },
    startSeconds: 2,
    clipSeconds: 12,
    loop: false,
  };
  assert.deepEqual(music.invitationMusicSource(libraryMusic), {
    src: "/music/mehndi-glow.mp3",
    title: "Mehndi Glow",
  });
  assert.deepEqual(music.invitationMusicSource(uploadMusic), {
    src: "/api/media/abc123",
    title: "Sangeet.mp3",
  });
  assert.deepEqual(
    music.invitationMusicSource({ ...uploadMusic, asset: { id: "abc123", name: "", mime: "audio/mpeg" } }),
    { src: "/api/media/abc123", title: "Background music" },
  );
  assert.equal(music.invitationMusicSource(null), null);
  assert.equal(music.invitationMusicSource({ ...libraryMusic, trackId: "gone" }), null);

  assert.deepEqual(music.musicWindow({ startSeconds: 10, clipSeconds: 30 }, 40), { start: 10, end: 40 });
  assert.deepEqual(music.musicWindow({ startSeconds: 35, clipSeconds: 30 }, 40), { start: 10, end: 40 });
  assert.deepEqual(music.musicWindow({ startSeconds: -5, clipSeconds: 10 }, 40), { start: 0, end: 10 });
  assert.deepEqual(music.musicWindow({ startSeconds: 100, clipSeconds: 10 }, 40), { start: 30, end: 40 });
  assert.deepEqual(music.musicWindow({ startSeconds: 10, clipSeconds: 15 }, null), { start: 10, end: 25 });
  assert.deepEqual(music.musicWindow({ startSeconds: 0, clipSeconds: Number.NaN }, null), { start: 0, end: 0.25 });

  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: true }, 0, 60), { position: 10, within: true });
  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: true }, 30, 60), { position: 10, within: true });
  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: true }, 45, 60), { position: 25, within: true });
  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: false }, 30, 60), { position: 40, within: false });
  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: false }, 12, 60), { position: 22, within: true });
  assert.deepEqual(music.videoMusicPosition({ startSeconds: 10, clipSeconds: 30, loop: true }, -5, 60), { position: 10, within: true });
  assert.equal(music.formatMusicTime(0), "0:00");
  assert.equal(music.formatMusicTime(75), "1:15");
  assert.equal(music.formatMusicTime(3600), "60:00");
  assert.equal(music.formatMusicTime(Number.NaN), "0:00");

  // 4. Event setup normalization validates every music field
  const base = { groomName: "Aarav", brideName: "Diya" };
  assert.equal(setupModule.EMPTY_SETUP.music, null);
  assert.equal(setupModule.normalizeEventSetup(base).music, null);
  assert.equal(setupModule.normalizeEventSetup({ ...base, music: null }).music, null);
  assert.deepEqual(setupModule.normalizeEventSetup({ ...base, music: libraryMusic }).music, libraryMusic);
  assert.deepEqual(setupModule.normalizeEventSetup({ ...base, music: uploadMusic }).music, uploadMusic);
  assert.deepEqual(
    setupModule.normalizeEventSetup({ ...base, music: { ...libraryMusic, asset: uploadMusic.asset } }).music,
    libraryMusic,
  );
  assert.equal(
    setupModule.parseEventSetup(JSON.stringify({ ...base, music: libraryMusic })).music?.trackId,
    "mehndi-glow",
  );
  assert.equal(setupModule.parseEventSetup("not json").music, null);
  assert.equal(setupModule.normalizeEventSetup({ ...base, music: undefined }).music, null);

  for (const invalid of [
    "music",
    [],
    { ...libraryMusic, source: "url" },
    { ...libraryMusic, trackId: "unknown-track" },
    { ...libraryMusic, trackId: null },
    { ...libraryMusic, startSeconds: -1 },
    { ...libraryMusic, startSeconds: 3601 },
    { ...libraryMusic, startSeconds: 1.5 },
    { ...libraryMusic, startSeconds: "5" },
    { ...libraryMusic, clipSeconds: 0 },
    { ...libraryMusic, clipSeconds: 601 },
    { ...libraryMusic, clipSeconds: 2.5 },
    { ...libraryMusic, loop: "yes" },
    { ...libraryMusic, loop: undefined },
    { ...uploadMusic, asset: null },
    { ...uploadMusic, asset: { ...uploadMusic.asset, mime: "audio/wav" } },
    { ...uploadMusic, asset: { ...uploadMusic.asset, id: "Bad-Id" } },
    { ...uploadMusic, asset: { ...uploadMusic.asset, name: undefined } },
  ]) {
    assertMp3Rejected({ ...base, music: invalid });
  }
  assert.throws(
    () => setupModule.normalizeEventSetup({ ...base, music: { ...libraryMusic, clipSeconds: 0 } }),
    /between 1 second and 10 minutes/,
  );
  assert.throws(
    () => setupModule.normalizeEventSetup({ ...base, music: { ...libraryMusic, loop: "yes" } }),
    /loops/,
  );
  assert.throws(
    () => setupModule.normalizeEventSetup({ ...base, music: { ...libraryMusic, trackId: "unknown-track" } }),
    /available background song/,
  );
  assert.throws(
    () => setupModule.normalizeEventSetup({ ...base, music: { ...uploadMusic, asset: null } }),
    /Upload an MP3/,
  );
  assert.throws(
    () =>
      setupModule.normalizeEventSetup({
        ...base,
        music: { ...uploadMusic, asset: { ...uploadMusic.asset, mime: "audio/wav" } },
      }),
    /must be an MP3/,
  );

  // 5. Private Blob authorization, MP3 signature verification and range streaming
  delete process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN;
  process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN = serverToken;
  global.fetch = async (request) => {
    if (String(request).includes("/api/weddings/")) throw new Error("Unexpected network call");
    throw new Error("Unexpected fetch: " + String(request));
  };

  const upload = await blob.authorizeInvitationMediaBlob(serverToken, "wedding-a", "host-a", "audio/mpeg", size);
  assert.equal(authorized.pathname, upload.pathname);
  assert.ok(upload.pathname.startsWith("memorica/invitation-audio/wedding-a/host-a/"));
  assert.ok(upload.pathname.endsWith("/music.mp3"));
  assert.deepEqual(authorized.allowedContentTypes, ["audio/mpeg"]);
  assert.equal(authorized.maximumSizeInBytes, size);
  assert.equal(authorized.allowOverwrite, false);
  assert.ok(authorized.validUntil > Date.now());

  const videoUpload = await blob.authorizeInvitationMediaBlob(serverToken, "wedding-a", "host-a", "video/mp4", size);
  assert.ok(videoUpload.pathname.startsWith("memorica/invitation-videos/wedding-a/host-a/"));
  assert.ok(videoUpload.pathname.endsWith("/video.mp4"));

  const url = example + "/" + upload.pathname;
  const asset = { ...upload, id: upload.id };
  metadata = { url, size, pathname: upload.pathname, contentType: "audio/mpeg" };

  global.fetch = async () => new Response(signature, { status: 206 });
  assert.equal(await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-b", asset.id, "audio/mpeg", "Sangeet.mp3"), null);
  assert.equal(await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-a", asset.id, "video/mp4", "Sangeet.mp3"), null);
  assert.equal(mem.size, 0, "Mismatched path/mime must not create an asset");

  metadata = { ...metadata, size: size + 1 };
  assert.equal(await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-a", asset.id, "audio/mpeg", "Sangeet.mp3"), null);
  metadata = { ...metadata, size };
  global.fetch = async () => new Response("not an mp3", { status: 206 });
  assert.equal(await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-a", asset.id, "audio/mpeg", "Sangeet.mp3"), null);
  assert.equal(mem.size, 0);

  global.fetch = async () => new Response(signature, { status: 206 });
  const registered = await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-a", asset.id, "audio/mpeg", "Sangeet.mp3");
  assert.deepEqual(registered, { id: asset.id, name: "Sangeet.mp3", mime: "audio/mpeg" });
  assert.equal(mem.get(asset.id).scope, "music");
  assert.equal(mem.get(asset.id).weddingId, "wedding-a");
  assert.equal(mem.get(asset.id).storageUrl, url);
  assert.equal(mem.get(asset.id).data.length, 0);
  assert.deepEqual(
    await blob.registerInvitationMediaBlob(serverToken, "wedding-a", "host-a", asset.id, "audio/mpeg", "Retry.mp3"),
    registered,
  );
  assert.equal(mem.size, 1, "Registration must be idempotent");

  assert.equal(blob.isInvitationMediaBlobUrl(url), true);
  assert.equal(blob.isInvitationVideoBlobUrl(url), false);
  assert.equal(blob.isInvitationMediaBlobUrl(example + "/memorica/invitation-videos/wedding-a/host-a/x/video.mp4"), true);
  assert.equal(blob.isInvitationMediaBlobUrl(url.replace(".private.", ".public.")), false);
  assert.equal(blob.isInvitationMediaBlobUrl(url.replace(".com/", ".com.invalid/")), false);
  assert.equal(blob.isInvitationMediaBlobUrl(null), false);

  global.fetch = async (address, options) => {
    assert.equal(address, url);
    assert.equal(options.headers.get("Authorization"), `Bearer ${serverToken}`);
    assert.equal(options.headers.get("Range"), `bytes=${size - 4}-${size - 1}`);
    return new Response("abcd", {
      status: 206,
      headers: { "Content-Range": `bytes ${size - 4}-${size - 1}/${size}` },
    });
  };
  const slice = await blob.readInvitationMediaBlob(url, registered, "bytes=-4", false);
  assert.equal(slice.status, 206);
  assert.equal(slice.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(slice.headers.get("Content-Length"), "4");
  assert.equal(await slice.text(), "abcd");

  const invalidRange = await blob.readInvitationMediaBlob(url, registered, "bytes=0-1,5-7", false);
  assert.equal(invalidRange.status, 416);
  assert.equal(invalidRange.headers.get("Content-Range"), `bytes */${size}`);

  const header = await blob.readInvitationMediaBlob(url, registered, null, true);
  assert.equal(header.status, 200);
  assert.equal(header.headers.get("Content-Length"), String(size));
  assert.equal(header.headers.get("Accept-Ranges"), "bytes");
  assert.equal(header.body, null);

  global.fetch = async () => new Response("nope", { status: 500 });
  const unavailable = await blob.readInvitationMediaBlob(url, registered, null, false);
  assert.equal(unavailable.status, 502);
  assert.equal(await unavailable.text(), "Music unavailable");

  headError = new mock["@vercel/blob"].BlobNotFoundError();
  const missing = await blob.readInvitationMediaBlob(url, registered, null, false);
  headError = undefined;
  assert.equal(missing.status, 404);

  delete process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN;
  assert.equal((await blob.readInvitationMediaBlob(url, registered, null, false)).status, 404);
  process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN = serverToken;

  // 6. MP3 blob route checks permissions, MIME, size and finalization
  const endpoint = "http://localhost:3000/api/weddings/wedding-a/invitation-music";
  const callPost = (body) => musicRoute.POST(jsonRequest(endpoint, "POST", body), { params: { id: "wedding-a" } });
  const callPut = (body) => musicRoute.PUT(jsonRequest(endpoint, "PUT", body), { params: { id: "wedding-a" } });

  mock.authUser = null;
  assert.equal((await callPost({ mime: "audio/mpeg", size })).status, 401);
  mock.authUser = { id: "host-a" };
  mock.access = { wedding: null, canManage: false };
  assert.equal((await callPost({ mime: "audio/mpeg", size })).status, 404);
  mock.access = { wedding: { id: "wedding-a" }, canManage: false };
  assert.equal((await callPost({ mime: "audio/mpeg", size })).status, 403);
  mock.access = { wedding: { id: "wedding-a" }, canManage: true };
  assert.equal((await callPost({ mime: "audio/wav", size })).status, 400);
  assert.equal((await callPost({ mime: "audio/mpeg", size: 11 })).status, 413);
  assert.equal((await callPost({ mime: "audio/mpeg", size: size + 1 })).status, 413);
  assert.equal((await callPost({ mime: "audio/mpeg", size: 12.5 })).status, 413);

  delete process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN;
  assert.equal((await callPost({ mime: "audio/mpeg", size })).status, 503);
  process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN = serverToken;

  const authResponse = await callPost({ mime: "audio/mpeg", size });
  assert.equal(authResponse.status, 200);
  const authBody = await authResponse.json();
  assert.match(authBody.id, /^[a-f0-9]{32}$/);
  assert.ok(authBody.pathname.startsWith("memorica/invitation-audio/wedding-a/host-a/"));
  assert.equal(authBody.clientToken, "synthetic-client-token");

  metadata = {
    url: example + "/" + authBody.pathname,
    size,
    pathname: authBody.pathname,
    contentType: "audio/mpeg",
  };
  assert.equal((await callPut({ id: "short", mime: "audio/mpeg", name: "Sangeet.mp3" })).status, 400);
  assert.equal((await callPut({ id: authBody.id, mime: "audio/mpeg", name: "" })).status, 400);
  assert.equal((await callPut({ id: authBody.id, mime: "audio/wav", name: "Sangeet.mp3" })).status, 400);

  global.fetch = async () => new Response("not an mp3", { status: 206 });
  assert.equal((await callPut({ id: authBody.id, mime: "audio/mpeg", name: "Sangeet.mp3" })).status, 422);

  global.fetch = async () => new Response(signature, { status: 206 });
  const finalizeResponse = await callPut({ id: authBody.id, mime: "audio/mpeg", name: "Sangeet.mp3" });
  assert.equal(finalizeResponse.status, 201);
  const finalized = await finalizeResponse.json();
  assert.deepEqual(finalized.asset, { id: authBody.id, name: "Sangeet.mp3", mime: "audio/mpeg" });
  assert.equal(mem.get(authBody.id).scope, "music");

  console.log(
    "PASS: built-in MP3s, setup validation, MP3 detection, private Blob auth/registration/range reads, and MP3 upload route permissions.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    global.fetch = oldFetch;
  });
