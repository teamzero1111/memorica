const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const mem = new Map();
const prefix = "/memorica/invitation-videos/";
const socialPrefix = "/memorica/social-videos/";
let authorized;
let metadata;
const mock = {
  "@vercel/blob": {
    BlobNotFoundError: class extends Error {},
    head: async () => metadata,
  },
  "@vercel/blob/client": {
    generateClientTokenFromReadWriteToken: async (options) => {
      authorized = options;
      return "synthetic-client-token";
    },
  },
  "@/lib/prisma": {
    prisma: { eventAsset: { upsert: async ({ where, create }) => {
      if (!mem.has(where.id)) mem.set(where.id, create);
      return mem.get(where.id);
    } } },
  },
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

const {
  authorizeInvitationVideoBlob,
  registerInvitationVideoBlob,
  authorizeSocialVideoBlob,
  registerSocialVideoBlob,
  isInvitationVideoBlobUrl,
  isInvitationMediaBlobUrl,
  readInvitationVideoBlob,
} =
  load("src/lib/invitation-video-blob.ts");
const size = 20 * 1024 * 1024;
const example = "https://demo.private.blob.vercel-storage.com";
const serverToken = "synthetic-server-token";
const oldFetch = global.fetch;

async function main() {
  process.env.INVITATION_VIDEO_BLOB_READ_WRITE_TOKEN = serverToken;
  const upload = await authorizeInvitationVideoBlob(serverToken, "wedding-a", "host-a", "video/mp4", size);
  assert.equal(authorized.pathname, upload.pathname);
  assert.ok(upload.pathname.startsWith(prefix.slice(1) + "wedding-a/host-a/"));
  assert.equal(authorized.maximumSizeInBytes, size);
  assert.equal(authorized.allowOverwrite, false);
  assert.deepEqual(authorized.allowedContentTypes, ["video/mp4"]);
  assert.ok(authorized.validUntil > Date.now());

  const url = example + "/" + upload.pathname;
  const signature = Buffer.from("000000186674797069736f6d", "hex");
  metadata = { url, size, pathname: upload.pathname, contentType: "video/mp4" };
  global.fetch = async () => new Response(signature, { status: 206 });
  assert.equal(await registerInvitationVideoBlob(serverToken, "wedding-a", "host-b", upload.id, "video/mp4", "Floral.mp4"), null);
  assert.equal(await registerInvitationVideoBlob(serverToken, "wedding-b", "host-a", upload.id, "video/mp4", "Floral.mp4"), null);

  metadata = { ...metadata, size: size + 1 };
  assert.equal(await registerInvitationVideoBlob(serverToken, "wedding-a", "host-a", upload.id, "video/mp4", "Floral.mp4"), null);
  metadata = { ...metadata, size };
  global.fetch = async () => new Response("not a real video");
  assert.equal(await registerInvitationVideoBlob(serverToken, "wedding-a", "host-a", upload.id, "video/mp4", "Floral.mp4"), null);

  global.fetch = async () => new Response(signature, { status: 206 });
  const asset = await registerInvitationVideoBlob(serverToken, "wedding-a", "host-a", upload.id, "video/mp4", "Floral.mp4");
  assert.equal(asset.id, upload.id);
  assert.equal(mem.get(asset.id).data.length, 0);
  assert.deepEqual(await registerInvitationVideoBlob(serverToken, "wedding-a", "host-a", upload.id, "video/mp4", "Retry.mp4"), asset);
  assert.equal(mem.size, 1);
  assert.ok(isInvitationVideoBlobUrl(url));
  assert.equal(isInvitationVideoBlobUrl(url.replace(".private.", ".public.")), false);
  assert.equal(isInvitationVideoBlobUrl(url.replace(".com/", ".com.invalid/")), false);

  global.fetch = async (address, options) => {
    assert.equal(address, url);
    assert.equal(options.headers.get("Authorization"), `Bearer ${serverToken}`);
    assert.equal(options.headers.get("Range"), `bytes=${size - 4}-${size - 1}`);
    return new Response("abcd", { status: 206, headers: { "Content-Range": `bytes ${size - 4}-${size - 1}/${size}` } });
  };
  const slice = await readInvitationVideoBlob(url, asset, "bytes=-4", false);
  assert.equal(slice.status, 206);
  assert.equal(slice.headers.get("Content-Length"), "4");
  assert.equal(await slice.text(), "abcd");
  const invalid = await readInvitationVideoBlob(url, asset, "bytes=0-1,5-7", false);
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("Content-Range"), `bytes */${size}`);
  const header = await readInvitationVideoBlob(url, asset, null, true);
  assert.equal(header.headers.get("Content-Length"), String(size));
  assert.equal(header.body, null);

  const socialSize = 6 * 1024 * 1024;
  const socialUpload = await authorizeSocialVideoBlob(serverToken, "wedding-a", "guest-a", "video/mp4", socialSize);
  assert.ok(socialUpload.pathname.startsWith(socialPrefix.slice(1) + "wedding-a/guest-a/"));
  assert.equal(authorized.maximumSizeInBytes, socialSize);
  const socialUrl = example + "/" + socialUpload.pathname;
  metadata = { url: socialUrl, size: socialSize, pathname: socialUpload.pathname, contentType: "video/mp4" };
  global.fetch = async () => new Response(signature, { status: 206 });
  const socialAsset = await registerSocialVideoBlob(serverToken, "wedding-a", "guest-a", socialUpload.id, "video/mp4", "Feed.mp4");
  assert.equal(socialAsset.id, socialUpload.id);
  assert.equal(mem.get(socialAsset.id).scope, "social");
  assert.equal(mem.get(socialAsset.id).socialUploaderId, "guest-a");
  assert.ok(isInvitationMediaBlobUrl(socialUrl));
  assert.equal(await registerSocialVideoBlob(serverToken, "wedding-a", "guest-b", socialUpload.id, "video/mp4", "Feed.mp4"), null);
  console.log("PASS: scoped invitation and feed video upload tokens, verified registration, and private range streaming.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => { global.fetch = oldFetch; });
