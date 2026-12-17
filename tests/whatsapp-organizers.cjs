const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
function load(file, mocks = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  new Function("require", "module", "exports", code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src", name.slice(2) + ".ts"), mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(file), name + ".ts"), mocks);
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

(async () => {
  for (const key of Object.keys(process.env)) if (key.startsWith("WHATSAPP_")) delete process.env[key];
  Object.assign(process.env, { WHATSAPP_ACCESS_TOKEN:"test-only", WHATSAPP_PHONE_NUMBER_ID:"123456",
    WHATSAPP_INVITATION_TEMPLATE:"memorica_wedding_celebration", MEMORICA_PUBLIC_URL:"https://memorica.example" });
  let currentUser = null, sends = 0, missingDetails = [], deliveryRows = [], guestRows = [];
  const verified = id => ({ id, email:`${id}@gmail.com`, googleSub:`google-${id}`, accountStatus:"verified" });
  const transport = load("src/lib/whatsapp.ts");
  const route = load("src/app/api/weddings/[id]/whatsapp/route.ts", {
    "@/lib/auth": { getAuthenticatedUserFromCookies:async () => currentUser },
    "@/lib/db": { getWeddingAccess:async (id, userId) => ({
      canManage: (id === "event-a" && ["owner-a","coadmin"].includes(userId)) || (id === "event-b" && userId === "owner-b"),
      wedding: {id, slug:id,eventTitle:"Test wedding",eventType:"Wedding",setup:{groomName:"Test Groom",brideName:"Test Bride"}},
    }) },
    "@/lib/event-setup": { missingEventDetails:() => missingDetails },
    "@/lib/invitations": { resolveInvitationChoiceForEvent: async (_event, key) => ({key:key||"overall",title:"Test wedding",card:{id:"testcard",name:"card.pdf",mime:"application/pdf"},target:"overall",isDefault:true}) },
    "@/lib/whatsapp": {...transport,sendWhatsAppInvitation:async () => { sends++; return "wamid.mock-only"; }},
    "@/lib/whatsapp-retries": {
      reserveInvitationSend:async input => ({delivery:{id:"test-reservation",guestId:input.guestId,invitationKey:input.invitationKey},queued:false}),
      completeInvitationSend:async () => { sends++; return {status:"accepted",message:"Synthetic accepted send"}; },
      InvitationRetryError:class extends Error {},
    },
    "@/lib/prisma": {prisma:{
      guest:{findFirst:async ({where}) => ({id:where.id,weddingId:where.weddingId,name:"Test Guest",phone:"+919876543210",inviteToken:"test-invite",invitationStatus:"not_shared"}),update:async () => ({}),findMany:async ({where}) => {
        assert.equal(where.weddingId,"event-a"); assert.equal(where.phone.endsWith,"3210"); return guestRows;
      }},
      whatsAppInvitation:{findMany:async ({where}) => {assert.equal(where.guest.weddingId,currentUser.id === "owner-b" ? "event-b" : "event-a"); return deliveryRows;},create:async () => ({id:"test-reservation"}),update:async () => ({}),updateMany:async () => ({count:1})},
      $transaction:async values => Promise.all(values),
    }},
  });
  const send = (id, consent = true) => route.POST(new NextRequest(`https://memorica.example/api/weddings/${id}/whatsapp`,{
    method:"POST",body:JSON.stringify({guestId:"test-guest",invitationKey:"overall",consentConfirmed:consent}),
  }),{params:{id}});
  for (const [id, user] of [["event-a",verified("owner-a")],["event-b",verified("owner-b")],["event-a",verified("coadmin")]]) {
    currentUser=user;
    const readiness=await route.GET(new NextRequest(`https://memorica.example/api/weddings/${id}/whatsapp`),{params:{id}});
    assert.equal((await readiness.json()).ready,true);
    assert.equal((await send(id)).status,200);
  }
  assert.equal(sends,3, "Different verified organizers work without per-host configuration");
  currentUser=verified("owner-a");
  const statusRequest = query => route.GET(new NextRequest(`https://memorica.example/api/weddings/event-a/whatsapp${query}`),{params:{id:"event-a"}});
  missingDetails=["Overall invitation card"];
  const incomplete=await (await statusRequest("")).json();
  assert.equal(incomplete.connectionReady,true);
  assert.equal(incomplete.ready,false,"Readiness must include every event requirement enforced by POST");
  assert(incomplete.missing.includes("Overall invitation card"));
  assert.equal((await send("event-a")).status,400);
  missingDetails=[];
  deliveryRows=[{guestId:"test-guest",invitationKey:"overall",status:"accepted",messageId:"wamid.mock-only",recipient:"+919876543210",createdAt:"2026-12-06T15:45:00Z",updatedAt:"2026-12-06T15:45:01Z",error:null}];
  guestRows=[{id:"test-guest",phone:"+919876543210"},{id:"invalid-guest",phone:"3210"}];
  const diagnostic=await (await statusRequest("?recipientLastFour=3210")).json();
  assert.equal(diagnostic.eventId,"event-a"); assert.equal(diagnostic.eventTitle,"Test wedding");
  assert.equal(diagnostic.organizerEmail,currentUser.email);
  assert.deepEqual(diagnostic.guestChecks.map(g=>g.phoneReady),[true,false]);
  assert.equal(diagnostic.deliveries[0].recipientLastFour,"3210");
  assert.equal(diagnostic.deliveries[0].messageId,"wamid.mock-only");
  assert.equal(diagnostic.deliveries[0].status,"accepted","Never substitute delivered for provider acceptance");
  assert(!JSON.stringify(diagnostic).includes("9876543210"),"Diagnostics must not expose recipient phone numbers");
  assert.equal((await statusRequest("?recipientLastFour=bad")).status,400);
  currentUser=verified("owner-a"); assert.equal((await send("event-a",false)).status,400);
  for (const user of [null,verified("guest"),verified("owner-b"),{...verified("owner-a"),accountStatus:"pending"},{...verified("owner-a"),googleSub:null}]) {
    currentUser=user;
    assert.equal((await send("event-a")).status,403);
    assert.equal((await route.GET(new NextRequest("https://memorica.example/api/weddings/event-a/whatsapp"),{params:{id:"event-a"}})).status,403);
  }
  assert.equal(sends,3,"Unauthorized or unconsented requests never reach the transport");
  console.log("PASS: multiple hosts and co-admins send only for managed events; guests, other-event owners, unverified users and requests without consent are blocked. No real messages sent.");
})().catch(error => {console.error(error);process.exitCode=1;});
