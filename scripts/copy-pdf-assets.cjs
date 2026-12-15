// Serve the worker/fonts from our own origin, pinned to the renderer version.
const fs = require("node:fs");
const path = require("node:path");
const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
const { version } = require(path.join(root, "package.json"));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Unexpected PDF.js version.");
const target = path.resolve("public/pdfjs", version);
fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(path.join(root, "legacy/build/pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs"));
for (const directory of ["cmaps", "standard_fonts", "wasm"]) {
  fs.cpSync(path.join(root, directory), path.join(target, directory), { recursive: true });
}
fs.copyFileSync(path.join(root, "LICENSE"), path.join(target, "LICENSE"));
console.log(`Prepared local PDF viewer assets (${version}).`);
