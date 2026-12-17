const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { NextRequest } = require("next/server");
function load(file, mocks) {
  const mod={exports:{}};
  const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(name=>{
    if(name in mocks)return mocks[name];
    if(name.startsWith("@/"))return load(path.resolve("src",name.slice(2)+".ts"),mocks);
    if(name.startsWith("."))return load(path.resolve(path.dirname(file),name+".ts"),mocks);
    return require(name);
  },mod,mod.exports);
  return mod.exports;
}
(async()=>{
  const {normalizeEventSetup}=load("src/lib/event-setup.ts",{});
  const event={id:"preview-event",slug:"payal-anukant",eventTitle:"Payal Weds Anukant",coupleNames:"Payal & Anukant",eventType:"Wedding",date:new Date("2026-12-20"),endDate:new Date("2026-12-21"),venue:"Test venue",description:null};
  const setup=normalizeEventSetup({groomName:"Anukant",brideName:"Payal",card:{id:"testcard123",name:"card.pdf",mime:"application/pdf"}});
  const dto={...event,date:event.date.toISOString(),endDate:event.endDate.toISOString(),setup,moodTheme:"emerald"};
  const {invitationOptions}=load("src/lib/event-setup.ts",{});
  let opened=0,analytics=[];
  const route=load("src/lib/routes/invite/[slug]/route.ts",{
    "@/lib/auth":{getAuthenticatedUserFromCookies:async()=>null},
    "@/lib/prisma":{prisma:{wedding:{findFirst:async()=>event},guest:{findFirst:async()=>({id:"test-guest",name:"Test Guest",inviteToken:"personal-test-token",invitationStatus:"link_shared"}),update:async()=>{opened++;return {id:"test-guest",name:"Test Guest",inviteToken:"personal-test-token",invitationStatus:"opened"};}},eventUpdate:{count:async()=>2}}},
    "@/lib/db":{getWeddingAccess:async()=>({role:"none",canManage:false,canViewUpdates:false,canAccessSocial:false,canAccessFamily:false,guestRecord:null}),mapWeddingToDTO:()=>dto,mapGuestToDTO:g=>({...g,rsvpStatus:"pending",rsvpNote:"",partySize:1}),trackAnalyticsEvent:async e=>analytics.push(e)},
    "@/lib/invitations":{resolveInvitationChoiceForEvent:async(ev,requestedKey)=>{const key=requestedKey||"overall";const choice=invitationOptions({eventTitle:ev.eventTitle,setup:ev.setup}).find(o=>o.key===key)||invitationOptions({eventTitle:ev.eventTitle,setup:ev.setup})[0];return choice?{key:choice.key,title:choice.title,card:choice.card,target:key==="overall"?"overall":key,isDefault:true}:null;}},
  });
  const publicResponse=await route.GET(new NextRequest("https://memorica.example/api/invite/payal-anukant?invitation=overall"),{params:{slug:event.slug}});
  assert.equal(publicResponse.status,200,"Viewing the invitation must not require sign-in");
  const publicData=await publicResponse.json();
  assert.equal(publicData.wedding.setup.brideName,"Payal");assert.equal(publicData.wedding.selectedCard.id,"testcard123");
  assert.equal(publicData.viewerAccess.isAuthenticated,false);assert.equal(publicData.viewerAccess.canViewUpdates,false,"Public viewing must not grant private update access");
  assert.equal(publicData.personalizedGuest,null);
  const personalResponse=await route.GET(new NextRequest("https://memorica.example/api/invite/payal-anukant?invitation=overall&guest=personal-test-token"),{params:{slug:event.slug}});
  assert.equal(personalResponse.status,200);assert.equal(opened,1);
  assert.equal((await personalResponse.json()).personalizedGuest.name,"Test Guest");
  assert(!JSON.stringify(analytics).includes("personal-test-token"),"Do not leak personal link tokens into analytics");
  dto.setup=normalizeEventSetup({...setup,invitationDesign:"photo-envelope",card:null,photos:[{id:"publicphoto123",name:"cover.jpg",mime:"image/jpeg"}]});
  const photoResponse=await route.GET(new NextRequest("https://memorica.example/api/invite/payal-anukant?invitation=overall"),{params:{slug:event.slug}});
  assert.equal(photoResponse.status,200,"A complete photo invitation must open without sign-in or a separate uploaded card");
  const photoData=await photoResponse.json();assert.equal(photoData.wedding.selectedCard.id,"publicphoto123");assert.equal(photoData.viewerAccess.canViewUpdates,false);
  console.log("PASS: invitation and uploaded card accessible without sign-in, personal invitation retained, private updates remain protected, tokens excluded from analytics.");
})().catch(error=>{console.error(error);process.exitCode=1;});
