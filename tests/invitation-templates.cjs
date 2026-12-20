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
assert.deepEqual(overall.map((scene) => scene.art), ["opening", "couple", "haldi", "varmala", "rsvp"]);
assert.match(overall[1].heading, /Arjun Krishnamurthy & Tara Srinivasan/);
assert.match(overall[2].detail, /10:15/);
assert.equal(overall[2].petals, true);
assert.equal(overall[3].petals, false);
assert.equal(overall[4].heading, wedding.venue);
assert.deepEqual(buildFloralWeddingScenes(wedding, setup, "haldi").map((scene) => scene.art), ["opening", "couple", "haldi", "rsvp"]);
assert.deepEqual(buildFloralWeddingScenes(wedding, { ...setup, subEvents: [] }, "overall").map((scene) => scene.art), ["opening", "couple", "rsvp"]);
assert.throws(() => buildFloralWeddingScenes(wedding, setup, "removed"), /ceremony name/);
assert.throws(() => buildFloralWeddingScenes({ ...wedding, venue: "" }, setup, "overall"), /Event Setup/);
assert.equal(invitationTemplateLink("https://example.test", "sample-wedding", "per-card-id"), "https://example.test/invite/sample-wedding?invitation=per-card-id");
const withSavedParents = {
  ...setup,
  partnerOneMother: "  Radhika Krishnamurthy ",
  partnerOneFather: "Mohan Krishnamurthy",
  partnerTwoMother: "  ",
  partnerTwoFather: "Vijay Srinivasan",
};
const enriched = buildFloralWeddingScenes(wedding, withSavedParents, "overall", {
  groomBirthplace: "  Mysuru ",
  brideBirthplace: "Chennai",
  venueAddress: " 123 Garden Road, Bengaluru 560001 ",
});
assert.deepEqual(enriched.map((scene) => scene.art), ["opening", "couple", "birthplaces", "family", "haldi", "varmala", "rsvp"]);
assert.deepEqual(enriched[3].entries, [
  { label: setup.groomName, text: "Mohan Krishnamurthy & Radhika Krishnamurthy" },
  { label: setup.brideName, text: "Vijay Srinivasan" },
]);
assert.deepEqual(enriched[2].entries, [
  { label: setup.groomName, text: "Mysuru" },
  { label: setup.brideName, text: "Chennai" },
]);
assert.equal(enriched.at(-1).address, "123 Garden Road, Bengaluru 560001");
assert.equal(enriched.at(-1).detail, "Scan to RSVP");
assert.equal(buildFloralWeddingScenes(wedding, withSavedParents, "overall")[2].art, "family");
assert.deepEqual(buildFloralWeddingScenes(wedding, withSavedParents, "haldi", {
  parents: null,
  brideBirthplace: "Chennai",
  venueAddress: " test garden ",
}).map((scene) => scene.art), ["opening", "couple", "birthplaces", "haldi", "rsvp"]);
const minimal = buildFloralWeddingScenes(wedding, withSavedParents, "overall", { parents: null, groomBirthplace: " ", venueAddress: " test garden " });
assert.deepEqual(minimal, overall, "Skipping optional details preserves the one-photo composition");
const overridden = buildFloralWeddingScenes(wedding, withSavedParents, "overall", {
  parents: { partnerOneMother: "", partnerOneFather: "", partnerTwoMother: "Special Guest", partnerTwoFather: "" },
});
assert.deepEqual(overridden[2].entries, [{ label: setup.groomName, text: "" }, { label: setup.brideName, text: "Special Guest" }]);
assert.equal(withSavedParents.partnerTwoMother, "  ");

const weddingRituals = buildFloralWeddingScenes(wedding, {
  ...setup,
  subEvents: [{ id: "ceremony", name: "Wedding", from: "2027-06-03T18:30" }],
}, "overall");
assert.deepEqual(weddingRituals.map((scene) => scene.art), ["opening", "couple", "varmala", "agni", "phere", "rsvp"]);
assert.ok(weddingRituals.slice(2, 5).every((scene) => scene.heading === "Wedding"));
console.log("Invitation template checks passed.");
