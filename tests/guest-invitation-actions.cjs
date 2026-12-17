const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");

// Exercise the action component's controls and asynchronous callbacks without a
// browser or network. Each render retains hook state as the mounted component does.
function harness({ responses = [], refreshFails = false, count = 1 } = {}) {
  const states = [], requests = [], completed = [], copied = [];
  let cursor = 0;
  const guests = Array.from({ length: count }, (_, i) => ({ id: `guest-${i}`, name: `Guest ${i}`, phone: "+919876543210", inviteToken: `test-token-${i}` }));
  const mockReact = { ...React, useEffect() {}, useState(initial) {
    const index = cursor++;
    if (!(index in states)) states[index] = initial;
    return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
  } };
  const mod = { exports: {} };
  const PreviewStub = () => null;
  const code = ts.transpileModule(fs.readFileSync("src/components/GuestInvitationActions.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function("require", "module", "exports", "fetch", "navigator", "window", code)(name => {
    if (name === "react") return mockReact;
    if (name === "@/lib/event-setup") return { invitationOptions: () => [{ key: "overall", title: "Test wedding", card: null }, { key:"haldi",title:"Haldi",card:null }] };
    if (name === "@/lib/types") return { encodeUserHintHeader: () => ({}) };
    if (name === "@/components/AuthProvider") return { useAuth: () => ({ user: null }) };
    if (name === "./invitations/InvitationSendPreview") return { default: PreviewStub };
    return require(name);
  }, mod, mod.exports, async (url, options) => {
    requests.push({ url, ...options });
    const response = responses.shift();
    if (response instanceof Error) throw response;
    assert(response, "Unexpected network request");
    return { ok: response.status >= 200 && response.status < 300, status: response.status, json: async () => {
      if (response.body === undefined) throw new Error("Not JSON");
      return response.body;
    } };
  }, { clipboard: { writeText: async text => copied.push(text) } }, { location: { origin: "https://memorica.example" } });
  function render() {
    cursor = 0;
    return mod.exports.default({ wedding: { id: "test-event", slug: "test-wedding", setup: { groomName: "Test", brideName: "Couple" } }, guests, onCompleted: async ids => {
      completed.push(ids);
      for (const id of ids) guests.splice(guests.findIndex(g => g.id === id), 1);
      if (refreshFails) throw new Error("List unavailable");
    } });
  }
  function nodes(node, predicate) {
    if (!node || typeof node !== "object") return [];
    return [...(predicate(node) ? [node] : []), ...React.Children.toArray(node.props?.children).flatMap(child => nodes(child, predicate))];
  }
  function text(node) { return typeof node === "string" ? node : React.Children.toArray(node?.props?.children).map(text).join(""); }
  function button(label) { const found = nodes(render(), n => n.type === "button" && text(n) === label); assert.equal(found.length, 1, label); return found[0]; }
  async function open(action = "send") {
    button(action === "send" ? "Send WhatsApp invitation" : `Copy link${guests.length > 1 ? "s" : ""}`).props.onClick();
    nodes(render(), n => n.type === "select")[0].props.onChange({ target: { value: "overall" } });
    if (action === "send") nodes(render(), n => n.type === "input" && n.props.type === "checkbox")[0].props.onChange({ target: { checked: true } });
    button(action === "send" ? "Send invitation" : "Copy personal links").props.onClick();
    for (let i = 0; i < 30; i++) await Promise.resolve();
  }
  return { open, button, requests, completed, copied, text: () => text(render()), alerts: () => nodes(render(), n => n.props?.role === "alert"), dialogs: () => nodes(render(), n => n.props?.role === "dialog"),
    review(key) { button("Send WhatsApp invitation").props.onClick(); nodes(render(), n => n.type === "select")[0].props.onChange({target:{value:key}}); },
    preview: () => nodes(render(), n => n.type === PreviewStub)[0]?.props,
  };
}

(async () => {
  const review = harness();
  review.review("haldi");
  assert.equal(review.preview().invitationKey,"haldi","Preview must use the selected ceremony");
  assert.equal(review.requests.length,0,"Opening the review must not send or record guest activity");
  assert.equal(review.button("Send invitation").props.disabled,true,"Consent is still required after choosing a preview");
  const failure = harness({ responses: [{ status: 400, body: { error: "Complete the event and invitation details first." } }] });
  await failure.open();
  assert.equal(failure.completed.length, 0, "A rejected send must not trigger a refresh that hides its error");
  assert.equal(failure.dialogs().length, 1);
  assert.match(failure.text(), /Complete the event and invitation details first/);
  assert.equal(failure.alerts().length, 1);

  const accepted = harness({ responses: [{ status: 200, body: { status: "accepted" } }] });
  await accepted.open();
  assert.deepEqual(accepted.completed, [["guest-0"]]);
  assert.equal(accepted.dialogs().length, 0);
  assert.match(accepted.text(), /Delivery is not yet confirmed/);
  assert.equal(accepted.requests[0].method, "POST");
  assert.equal(JSON.parse(accepted.requests[0].body).consentConfirmed, true);

  const partial = harness({ count: 2, responses: [{ status: 200, body: { status: "accepted" } }, { status: 502, body: { error: "Sender rejected the request." } }] });
  await partial.open();
  assert.deepEqual(partial.completed, [["guest-0"]]);
  assert.match(partial.text(), /1 invitation\(s\) accepted/);
  assert.match(partial.text(), /Guest 1: Sender rejected/);
  assert.equal(partial.dialogs().length, 1);

  for (const response of [{ status: 503 }, { status: 200, body: { ready: true } }, new Error("Network unavailable")]) {
    const unknown = harness({ responses: [response] });
    await unknown.open();
    assert.equal(unknown.completed.length, 0, "An uncertain response must never count as acceptance");
    assert.equal(unknown.alerts().length, 1);
  }
  const refreshFailure = harness({ refreshFails: true, responses: [{ status: 200, body: { status: "accepted" } }] });
  await refreshFailure.open();
  assert.match(refreshFailure.text(), /accepted by WhatsApp/);
  assert.match(refreshFailure.text(), /Could not refresh the guest list/);
  assert.equal(refreshFailure.requests.length, 1, "Never retry automatically after a refresh failure");

  const copy = harness();
  await copy.open("copy");
  assert.match(copy.copied[0], /guest=test-token-0/);
  assert.equal(copy.requests.length, 0, "Copying must never send or mutate invitation status");
  assert.equal(copy.completed.length, 0);
  assert.match(copy.text(), /No WhatsApp message was sent/);
  console.log("PASS: visible send errors, accepted and partial sends, uncertain responses, refresh failures, and copying without sending. All transport calls mocked.");
})().catch(error => { console.error(error); process.exitCode = 1; });
