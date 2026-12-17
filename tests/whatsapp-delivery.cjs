const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const crypto = require("node:crypto");
const { NextRequest } = require("next/server");
const { testDatabase } = require("./helpers/database.cjs");
const database = testDatabase("delivery");
const cache = new Map();
function load(file, mocks = {}) {
  const filename = path.resolve(file);
  if (!Object.keys(mocks).length && cache.has(filename)) return cache.get(filename).exports;
  const mod = { exports: {} };
  if (!Object.keys(mocks).length) cache.set(filename,mod);
  const code = ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src",name.slice(2)+".ts"),mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(filename),name+".ts"),mocks);
    return require(name);
  },mod,mod.exports);
  return mod.exports;
}

(async () => {
  database.setup();
  for (const key of Object.keys(process.env)) if (key.startsWith("WHATSAPP_")) delete process.env[key];
  Object.assign(process.env,{WHATSAPP_APP_SECRET:"synthetic-app-secret-only",WHATSAPP_WEBHOOK_VERIFY_TOKEN:"v".repeat(64),WHATSAPP_PHONE_NUMBER_ID:"123456",WHATSAPP_BUSINESS_ACCOUNT_ID:"test-waba",WHATSAPP_ACCESS_TOKEN:"mock-never-real",WHATSAPP_INVITATION_TEMPLATE:"memorica_wedding_celebration",MEMORICA_PUBLIC_URL:"https://memorica.example"});
  const { prisma } = load("src/lib/prisma.ts");
  const deliveryModule = load("src/lib/whatsapp-delivery.ts");
  const route = load("src/app/api/webhooks/whatsapp/route.ts");
  const signature = body => "sha256="+crypto.createHmac("sha256","synthetic-app-secret-only").update(body).digest("hex");
  const notify = (payload, customSignature) => {
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    return route.POST(new NextRequest("https://memorica.example/api/webhooks/whatsapp",{method:"POST",headers:{"x-hub-signature-256":customSignature === undefined ? signature(raw) : customSignature},body:raw}));
  };
  function report(messageId,status,extra={},phoneNumberId="123456") {
    return {object:"whatsapp_business_account",entry:[{id:"test-waba",changes:[{field:"messages",value:{metadata:{phone_number_id:phoneNumberId},statuses:[{id:messageId,status,timestamp:"1796573395",...extra}]}}]}]};
  }
  const user=await prisma.user.create({data:{name:"Test Organizer",email:"delivery@example.com",googleSub:"mock-google",onboardingCompleted:true}});
  const wedding=await prisma.wedding.create({data:{ownerUserId:user.id,eventTitle:"Test Wedding",coupleNames:"Test Couple",slug:"delivery-test",date:new Date("2026-12-10"),endDate:new Date("2026-12-12"),venue:"Test venue"}});
  const guest=await prisma.guest.create({data:{weddingId:wedding.id,name:"Test Guest",phone:"+919876543210"}});
  let row=await prisma.whatsAppInvitation.create({data:{guestId:guest.id,invitationKey:"overall",recipient:guest.phone,consentAt:new Date(),messageId:"wamid.original",status:"accepted"}});
  const current=()=>prisma.whatsAppInvitation.findUniqueOrThrow({where:{id:row.id}});
  try {
    const challenge=await route.GET(new NextRequest("https://memorica.example/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token="+"v".repeat(64)+"&hub.challenge=123456"));
    assert.equal(challenge.status,200);assert.equal(await challenge.text(),"123456");assert.equal(challenge.headers.get("cache-control"),"no-store");
    assert.equal((await route.GET(new NextRequest("https://memorica.example/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123"))).status,403);
    assert.equal((await notify(report("wamid.original","delivered"),"sha256="+"0".repeat(64))).status,401);
    assert.equal((await notify(report("wamid.original","delivered"),"garbage")).status,401);
    assert.equal((await current()).status,"accepted");
    assert.equal((await notify("{bad-json")).status,400);
    assert.equal((await notify(report("wamid.original","sent"))).status,200);
    assert.equal((await current()).status,"sent");
    await notify(report("wamid.original","delivered"));
    row=await current();assert.equal(row.status,"delivered");assert(row.statusAt instanceof Date);
    await notify(report("wamid.original","sent"));
    await notify(report("wamid.original","failed",{errors:[{code:131049}]}));
    await notify(report("wamid.original","delivered"));
    assert.equal((await current()).updatedAt.getTime(),row.updatedAt.getTime(),"Duplicate, stale and contradictory notifications must not regress Delivered");
    await notify(report("wamid.original","read"));assert.equal((await current()).status,"read");
    await notify(report("wamid.original","delivered"));assert.equal((await current()).status,"read");
    await prisma.whatsAppInvitation.update({where:{id:row.id},data:{status:"accepted",error:null}});
    await notify(report("wamid.original","read",{},"other-sender"));assert.equal((await current()).status,"accepted");
    const wrongAccount=report("wamid.original","read");wrongAccount.entry[0].id="other-waba";await notify(wrongAccount);assert.equal((await current()).status,"accepted");
    await notify(report("wamid.original","failed",{errors:[{code:131049,message:"private-raw-error",error_data:{details:"recipient and token must not be saved"}}]}));
    row=await current();assert.equal(row.status,"failed");assert.match(row.error,/131049/);assert.match(row.error,/24 hours/);assert(!row.error.includes("private-raw-error"));
    await notify(report("wamid.original","sent"));assert.equal((await current()).status,"failed");
    await notify(report("wamid.original","delivered"));assert.equal((await current()).status,"delivered","A real delivery report is stronger evidence than a previous failure");
    const validUser={id:user.id,email:user.email,googleSub:user.googleSub,accountStatus:"verified"};
    let transportCalls=0, mode="early", oldAttempt="a".repeat(64);
    const sendRoute=load("src/app/api/weddings/[id]/whatsapp/route.ts",{
      "@/lib/auth":{getAuthenticatedUserFromCookies:async()=>validUser},
      "@/lib/db":{getWeddingAccess:async()=>({canManage:true,wedding:{...wedding,setup:{groomName:"Test",brideName:"Couple"}}})},
      "@/lib/event-setup":{missingEventDetails:()=>[]},
      "@/lib/invitations":{resolveInvitationChoiceForEvent:async (_event,key)=>({key:key||"overall",title:"Test wedding",card:{id:"testcard",name:"card.pdf",mime:"application/pdf"},target:"overall",isDefault:true})},
      "@/lib/whatsapp":{...load("src/lib/whatsapp.ts"),sendWhatsAppInvitation:async input=>{
        transportCalls++;assert(/^[a-f0-9]{64}$/.test(input.attemptToken));assert.notEqual(input.attemptToken,oldAttempt);
        if(mode==="early")await deliveryModule.applyDeliveryReports(report("wamid.early","read",{biz_opaque_callback_data:input.attemptToken}));
        else await deliveryModule.applyDeliveryReports(report("wamid.original","failed",{biz_opaque_callback_data:oldAttempt,errors:[{code:131049}]}));
        return mode==="early"?"wamid.early":"wamid.retry";
      }},
    });
    const send=()=>sendRoute.POST(new NextRequest(`https://memorica.example/api/weddings/${wedding.id}/whatsapp`,{method:"POST",body:JSON.stringify({guestId:guest.id,invitationKey:"overall",consentConfirmed:true})}),{params:{id:wedding.id}});
    await prisma.whatsAppInvitation.delete({where:{id:row.id}});
    await prisma.whatsAppRecipientState.deleteMany({}); // New independent send scenario.
    assert.equal((await send()).status,200);
    row=await prisma.whatsAppInvitation.findUniqueOrThrow({where:{guestId_invitationKey:{guestId:guest.id,invitationKey:"overall"}}});
    assert.equal(row.status,"read","A callback arriving before the HTTP response must survive the Accepted write");assert.equal(row.messageId,"wamid.early");
    assert.equal((await send()).status,409);assert.equal(transportCalls,1,"Confirmed sends cannot be resent");
    await prisma.whatsAppInvitation.update({where:{id:row.id},data:{status:"failed",error:"Meta code 131050: Opted out",attemptToken:oldAttempt,messageId:"wamid.original",statusAt:new Date()}});
    assert.equal((await send()).status,409);
    await prisma.whatsAppInvitation.update({where:{id:row.id},data:{error:"Meta code 131049: Limited",statusAt:new Date()}});
    await prisma.whatsAppRecipientState.updateMany({data:{optedOut:false,blockedUntil:null}}); // Independent limit fixture, not an opt-out reversal API.
    assert.equal((await send()).status,409);
    mode="retry";
    await prisma.whatsAppInvitation.update({where:{id:row.id},data:{error:"Meta code 131026: Could not deliver"}});
    await prisma.whatsAppRecipientState.updateMany({data:{blockedUntil:null}});
    assert.equal((await send()).status,200);
    row=await current();assert.equal(row.status,"accepted");assert.equal(row.messageId,"wamid.retry");assert.notEqual(row.attemptToken,oldAttempt);
    await notify(report("wamid.original","failed",{biz_opaque_callback_data:oldAttempt,errors:[{code:131049}]}));
    assert.equal((await current()).status,"accepted","Reports from an older attempt cannot corrupt a new send");
    await notify(report("wamid.unknown","read"));assert.equal((await current()).status,"accepted");
    await notify({object:"whatsapp_business_account",entry:[{id:"test-waba",changes:[{field:"messages",value:{metadata:{phone_number_id:"123456"},messages:[{text:{body:"private inbound content"}}]}}]}]});
    assert.equal((await current()).status,"accepted","Inbound messages must be ignored");
    const tooLarge="x".repeat(1024*1024+1);assert.equal((await notify(tooLarge)).status,413);
    const unavailable=load("src/app/api/webhooks/whatsapp/route.ts",{"@/lib/whatsapp-delivery":{...deliveryModule,applyDeliveryReports:async()=>{throw new Error("private database failure");}}});
    const raw=JSON.stringify(report("wamid.retry","sent"));
    const unavailableResult=await unavailable.POST(new NextRequest("https://memorica.example/api/webhooks/whatsapp",{method:"POST",body:raw,headers:{"x-hub-signature-256":signature(raw)}}));
    assert.equal(unavailableResult.status,503);assert(!(await unavailableResult.text()).includes("private database"));
    delete process.env.WHATSAPP_APP_SECRET;assert.equal((await notify(report("wamid.retry","read"))).status,503);
    console.log("PASS: webhook challenge, signatures, sender/account scope, sent/delivered/read/failed, sanitized errors, duplicates and ordering, early callbacks, retry isolation, opt-out/24h protections, bounded payloads, database retry response. No real messages sent.");
  } finally { await prisma.$disconnect(); await database.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
