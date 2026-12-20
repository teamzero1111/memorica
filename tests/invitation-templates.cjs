const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(filename) {
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const target = { exports: {} };
  new Function("require", "module", "exports", source)((name) =>
    name.startsWith(".") ? load(path.resolve(path.dirname(filename), name + ".ts")) : require(name),
  target, target.exports);
  return target.exports;
}

const { buildFloralWeddingScenes, invitationTemplateLink } = load(path.join(__dirname, "../src/lib/invitation-templates/catalog.ts"));

const wedding = { date: "2027-06-01", endDate: "2027-06-03", venue: "Test Garden" };
const setup = {
  groomName: "Arjun Krishnamurthy",
  brideName: "Tara Srinivasan",
  subEvents: [
    { id: "wedding", name: "Varmala", from: "2027-06-03T18:30" },
    { id: "haldi", name: "Haldi", from: "2027-06-01T10:15" },
  ],
};
const overall = buildFloralWeddingScenes(wedding, setup, "overall");
assert.deepEqual(overall.map((scene) => scene.art), ["blessing", "couple", "haldi", "varmala", "rsvp"]);
assert.match(overall[1].heading, /Arjun Krishnamurthy & Tara Srinivasan/);
assert.match(overall[2].detail, /10:15/);
assert.equal(overall[2].petals, true);
assert.equal(overall[3].petals, false);
assert.equal(overall[4].heading, wedding.venue);
assert.deepEqual(buildFloralWeddingScenes(wedding, setup, "haldi").map((scene) => scene.art), ["blessing", "couple", "haldi", "rsvp"]);
assert.deepEqual(buildFloralWeddingScenes(wedding, { ...setup, subEvents: [] }, "overall").map((scene) => scene.art), ["blessing", "couple", "rsvp"]);
assert.throws(() => buildFloralWeddingScenes(wedding, setup, "removed"), /ceremony name/);
assert.throws(() => buildFloralWeddingScenes({ ...wedding, venue: "" }, setup, "overall"), /Event Setup/);
assert.equal(invitationTemplateLink("https://example.test", "sample-wedding", "per-card-id"), "https://example.test/invite/sample-wedding?invitation=per-card-id");
console.log("Invitation template checks passed.");
