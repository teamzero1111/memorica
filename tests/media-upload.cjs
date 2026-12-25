const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { createRequire } = require("node:module");
const { NextRequest } = require("next/server");

const { testDatabase } = require("./helpers/database.cjs");
const database = testDatabase("media");

const moduleCache = new Map();
const SRC_DIR = path.resolve("src");

let activeAuthUser = null;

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

function loadTs(file, stubs = {}) {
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
    if (Object.prototype.hasOwnProperty.call(stubs, name)) {
      return stubs[name];
    }
    if (name.startsWith("@/")) {
      const target = resolveTsFile(path.join(SRC_DIR, name.slice(2)));
      if (target) return loadTs(target, stubs);
    }
    if (name.startsWith(".")) {
      const target = resolveTsFile(path.resolve(path.dirname(filename), name));
      if (target) return loadTs(target, stubs);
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


function makeUploadRequest(weddingId, bytes, fileName, claimedMime, scope) {
  const form = new FormData();
  const blob = new Blob([bytes], { type: claimedMime });
  form.append("file", blob, fileName);
  const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
  return new NextRequest(
    `http://localhost:3000/api/weddings/${weddingId}/media${qs}`,
    {
      method: "POST",
      body: form,
    }
  );
}

(async () => {
  database.setup();

  const authStub = {
    getAuthenticatedUserFromCookies: async () => activeAuthUser,
  };

  const { prisma } = loadTs("src/lib/prisma.ts", { "@/lib/auth": authStub });
  const { detectMediaMime, isHeifOrAvif } = loadTs("src/lib/storage.ts", {
    "@/lib/auth": authStub,
  });
  const { createWedding, updateWedding } = loadTs("src/lib/db.ts", {
    "@/lib/auth": authStub,
  });
  const { upload, read } = loadTs("src/lib/routes/media/route.ts", {
    "@/lib/auth": authStub,
  });

  try {
    // 1. Magic-byte detection checks
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const pdfWithBom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("  %PDF-1.7\n1 0 obj\n"),
    ]);
    const mp4Bytes = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const mp3Bytes = Buffer.from([
      0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfb,
      0x50, 0x00,
    ]);
    const heicBytes = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
    ]);
    const svgSpoof = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");

    assert.equal(detectMediaMime(pngBytes), "image/png");
    assert.equal(detectMediaMime(jpgBytes), "image/jpeg");
    assert.equal(detectMediaMime(pdfWithBom), "application/pdf");
    assert.equal(detectMediaMime(mp4Bytes), "video/mp4");
    assert.equal(detectMediaMime(mp3Bytes), "audio/mpeg");
    assert.equal(isHeifOrAvif(heicBytes), true);
    assert.equal(detectMediaMime(heicBytes), null);
    assert.equal(detectMediaMime(svgSpoof), null);

    // 2. Create owner & wedding
    const owner = await prisma.user.create({
      data: {
        name: "Bhuwan",
        phone: "+919999999999",
        onboardingCompleted: true,
      },
    });
    const wedding = await createWedding({
      ownerUserId: owner.id,
      eventType: "Wedding",
      eventTitle: "Wedding",
      date: "2026-12-01T00:00:00.000Z",
      endDate: "2026-12-02T00:00:00.000Z",
      venue: "Lucknow, Uttar Pradesh",
    });

    activeAuthUser = {
      id: owner.id,
      name: owner.name,
      email: null,
      phone: owner.phone,
      avatarUrl: null,
      googleSub: null,
      accountStatus: "verified",
      onboardingCompleted: true,
      createdAt: owner.createdAt.toISOString(),
    };

    // 3. Upload a standard JPEG invitation card (works on Node 18 where globalThis.File is undefined)
    const resJpg = await upload(
      makeUploadRequest(wedding.id, jpgBytes, "wedding-card.jpg", "image/jpeg"),
      wedding.id
    );
    assert.equal(resJpg.status, 201);
    const bodyJpg = await resJpg.json();
    assert.ok(bodyJpg.asset?.id);
    assert.equal(bodyJpg.asset.mime, "image/jpeg");
    assert.equal(bodyJpg.asset.name, "wedding-card.jpg");

    // 4. Upload a PNG saved with a .jpg extension or blank MIME type -> normalized to verified image/png
    const resMisnamed = await upload(
      makeUploadRequest(wedding.id, pngBytes, "whatsapp-card.jpg", "image/jpeg"),
      wedding.id
    );
    assert.equal(resMisnamed.status, 201);
    const bodyMisnamed = await resMisnamed.json();
    assert.equal(bodyMisnamed.asset.mime, "image/png");

    const resBlankMime = await upload(
      makeUploadRequest(wedding.id, pdfWithBom, "invite.pdf", ""),
      wedding.id
    );
    assert.equal(resBlankMime.status, 201);
    const bodyPdf = await resBlankMime.json();
    assert.equal(bodyPdf.asset.mime, "application/pdf");

    // 5. Reject HEIC cleanly with a helpful error message (never misclassified as video/mp4)
    const resHeic = await upload(
      makeUploadRequest(wedding.id, heicBytes, "iphone-card.heic", "image/heic"),
      wedding.id
    );
    assert.equal(resHeic.status, 400);
    const bodyHeic = await resHeic.json();
    assert.match(bodyHeic.error, /HEIC/i);

    // 6. Reject spoofed SVG disguised as image/jpeg
    const resSpoof = await upload(
      makeUploadRequest(wedding.id, svgSpoof, "evil.jpg", "image/jpeg"),
      wedding.id
    );
    assert.equal(resSpoof.status, 400);

    // 7. Reject PDF on photo-only scope
    const resPdfInPhoto = await upload(
      makeUploadRequest(wedding.id, pdfWithBom, "doc.pdf", "application/pdf", "photo"),
      wedding.id
    );
    assert.equal(resPdfInPhoto.status, 400);

    // 8. Host can immediately preview uploaded card before saving setup
    const previewRes = await read(bodyJpg.asset.id);
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get("content-type"), "image/jpeg");
    const previewBuf = Buffer.from(await previewRes.arrayBuffer());
    assert.deepEqual(previewBuf, jpgBytes);

    // 9. Unauthenticated viewer cannot read unattached/incomplete card
    activeAuthUser = null;
    const blockedRes = await read(bodyJpg.asset.id);
    assert.equal(blockedRes.status, 404);

    // 10. Save wedding setup with uploaded card -> unauthenticated guest CAN view it
    await updateWedding(wedding.id, owner.id, {
      description: "Join us to celebrate!",
      setup: {
        ...wedding.setup,
        groomName: "Aarav",
        brideName: "Diya",
        card: bodyJpg.asset,
      },
    });
    const publicRes = await read(bodyJpg.asset.id);
    assert.equal(publicRes.status, 200);
    assert.equal(publicRes.headers.get("content-type"), "image/jpeg");

    // 11. Video uploads use detected bytes and a production-safe size limit.
    activeAuthUser = { id: owner.id };
    const videoRes = await upload(makeUploadRequest(wedding.id, mp4Bytes, "invitation.mp4", ""), wedding.id);
    assert.equal(videoRes.status, 201);
    const video = (await videoRes.json()).asset;
    assert.equal(video.mime, "video/mp4");
    const webmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00]);
    const webmRes = await upload(makeUploadRequest(wedding.id, webmBytes, "ceremony.webm", "video/webm"), wedding.id);
    assert.equal(webmRes.status, 201);
    const ceremonyVideo = (await webmRes.json()).asset;
    const oversized = Buffer.alloc(4 * 1024 * 1024 + 1);
    mp4Bytes.copy(oversized);
    assert.equal((await upload(makeUploadRequest(wedding.id, oversized, "spoof.jpg", "image/jpeg"), wedding.id)).status, 413);
    assert.equal((await upload(makeUploadRequest(wedding.id, mp4Bytes, "video.mp4", "video/mp4", "photo"), wedding.id)).status, 400);
    const movBytes = Buffer.from(mp4Bytes);
    movBytes.write("qt  ", 8, "ascii");
    assert.equal(detectMediaMime(movBytes), null);
    assert.equal((await upload(makeUploadRequest(wedding.id, movBytes, "invite.mov", "video/quicktime"), wedding.id)).status, 400);

    // Background music: MP3 only, private until attached, 4 MiB multipart limit.
    const musicRes = await upload(makeUploadRequest(wedding.id, mp3Bytes, "sangeet.mp3", "audio/mpeg", "music"), wedding.id);
    assert.equal(musicRes.status, 201);
    const music = (await musicRes.json()).asset;
    assert.equal(music.mime, "audio/mpeg");
    assert.equal(music.name, "sangeet.mp3");
    assert.equal((await upload(makeUploadRequest(wedding.id, jpgBytes, "not-music.jpg", "image/jpeg", "music"), wedding.id)).status, 400);
    const oversizedMusic = Buffer.alloc(4 * 1024 * 1024 + 1);
    mp3Bytes.copy(oversizedMusic);
    assert.equal((await upload(makeUploadRequest(wedding.id, oversizedMusic, "big.mp3", "audio/mpeg", "music"), wedding.id)).status, 413);

    const request = range => new NextRequest(`http://localhost:3000/api/media/${video.id}`, { headers: range ? { Range: range } : {} });
    activeAuthUser = null;
    assert.equal((await read(video.id, request("bytes=0-1"))).status, 404, "Ranges cannot bypass unpublished media access");
    assert.equal((await read(music.id, request("bytes=0-1"))).status, 404, "Unpublished music stays private");
    await updateWedding(wedding.id, owner.id, { setup: {
      ...wedding.setup, groomName: "Aarav", brideName: "Diya", card: video,
      music: { source: "upload", trackId: null, asset: music, startSeconds: 0, clipSeconds: 10, loop: true },
      subEvents: [{ id: "ceremony", name: "Ceremony", from: "2026-12-01T12:00", to: "2026-12-01T13:00", remarks: "", useOverallInvitation: false, card: ceremonyVideo }],
    } });

    // 12. Guests stream and seek attached overall/sub-event videos without signing in.
    const wholeVideo = await read(video.id, request());
    assert.equal(wholeVideo.status, 200);
    assert.equal(wholeVideo.headers.get("accept-ranges"), "bytes");
    assert.deepEqual(Buffer.from(await wholeVideo.arrayBuffer()), mp4Bytes);
    for (const [range, start, end] of [["bytes=0-1", 0, 1], ["bytes=8-", 8, 11], ["bytes=-4", 8, 11], ["bytes=0-999", 0, 11]]) {
      const result = await read(video.id, request(range));
      assert.equal(result.status, 206);
      assert.equal(result.headers.get("content-range"), `bytes ${start}-${end}/${mp4Bytes.length}`);
      assert.equal(result.headers.get("content-length"), String(end - start + 1));
      assert.deepEqual(Buffer.from(await result.arrayBuffer()), mp4Bytes.subarray(start, end + 1));
    }
    for (const range of ["bytes=12-", "bytes=4-2", "bytes=-0", "bytes=0-1,3-4", "bytes=", "bytes=9007199254740992-"]) {
      const result = await read(video.id, request(range));
      assert.equal(result.status, 416);
      assert.equal(result.headers.get("content-range"), "bytes */12");
    }
    const head = await read(video.id, request(), true);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), "12");
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    assert.equal((await read(ceremonyVideo.id)).headers.get("content-type"), "video/webm");
    const hidden = await prisma.eventAsset.create({ data: { weddingId: wedding.id, name: "private.mp4", mime: "video/mp4", scope: "social", data: mp4Bytes } });
    assert.equal((await read(hidden.id, request("bytes=0-1"))).status, 404, "Private media stays private for range requests");

    // Attached background music streams inline with byte ranges for guests.
    const wholeMusic = await read(music.id, request());
    assert.equal(wholeMusic.status, 200);
    assert.equal(wholeMusic.headers.get("content-type"), "audio/mpeg");
    assert.equal(wholeMusic.headers.get("accept-ranges"), "bytes");
    assert.deepEqual(Buffer.from(await wholeMusic.arrayBuffer()), mp3Bytes);
    const musicRange = await read(music.id, request("bytes=0-3"));
    assert.equal(musicRange.status, 206);
    assert.equal(musicRange.headers.get("content-range"), `bytes 0-3/${mp3Bytes.length}`);
    assert.deepEqual(Buffer.from(await musicRange.arrayBuffer()), mp3Bytes.subarray(0, 4));
    const musicHead = await read(music.id, request(), true);
    assert.equal(musicHead.status, 200);
    assert.equal(musicHead.headers.get("content-length"), String(mp3Bytes.length));

    // 13. Existing large PDFs stream inline, with the same publication and privacy guards.
    activeAuthUser = { id: owner.id };
    const pdfBytes = Buffer.alloc(5 * 1024 * 1024, 32);
    pdfWithBom.copy(pdfBytes);
    const pdfUpload = await upload(makeUploadRequest(wedding.id, pdfBytes, "multi-page.pdf", "application/pdf"), wedding.id);
    assert.equal(pdfUpload.status, 201);
    const pdf = (await pdfUpload.json()).asset;
    const pdfRequest = range => new NextRequest(`http://localhost:3000/api/media/${pdf.id}`, { headers: range ? { Range: range } : {} });
    assert.equal((await read(pdf.id, pdfRequest(), true)).status, 200, "Host may preview an unsaved PDF");
    activeAuthUser = null;
    assert.equal((await read(pdf.id, pdfRequest("bytes=0-99"))).status, 404);
    assert.equal((await read(pdf.id, pdfRequest(), true)).status, 404);
    await updateWedding(wedding.id, owner.id, { setup: { ...wedding.setup, groomName: "Aarav", brideName: "Diya", card: pdf } });
    const fullPdf = await read(pdf.id, pdfRequest());
    assert.equal(fullPdf.status, 200);
    assert.equal(fullPdf.headers.get("content-type"), "application/pdf");
    assert.match(fullPdf.headers.get("content-disposition"), /^inline/);
    assert.equal(fullPdf.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await fullPdf.arrayBuffer()), pdfBytes);
    const partialPdf = await read(pdf.id, pdfRequest("bytes=1048576-2097151"));
    assert.equal(partialPdf.status, 206);
    assert.equal(partialPdf.headers.get("content-range"), `bytes 1048576-2097151/${pdfBytes.length}`);
    assert.deepEqual(Buffer.from(await partialPdf.arrayBuffer()), pdfBytes.subarray(1048576, 2097152));
    const pdfHead = await read(pdf.id, pdfRequest(), true);
    assert.equal(pdfHead.headers.get("content-length"), String(pdfBytes.length));
    assert.equal((await pdfHead.arrayBuffer()).byteLength, 0);
    assert.equal((await read(pdf.id, pdfRequest(`bytes=${pdfBytes.length}-`))).status, 416);
    const privatePdf = await prisma.eventAsset.create({ data: { weddingId: wedding.id, name: "receipt.pdf", mime: "application/pdf", scope: "receipt", data: pdfWithBom } });
    assert.equal((await read(privatePdf.id, pdfRequest("bytes=0-9"))).status, 404);
    assert.equal((await read(privatePdf.id, pdfRequest(), true)).status, 404);

    console.log(
      "Media upload tests passed (validated uploads, public video/music/PDF streaming, large PDFs, byte ranges/HEAD, unpublished and private media access)"
    );
  } finally {
    await prisma.$disconnect();
    await database.cleanup();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
