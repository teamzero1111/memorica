const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {NextRequest}=require("next/server");
const {testDatabase}=require("./helpers/database.cjs");
const database=testDatabase("guestaccess");
const cache=new Map();let currentUser=null; const sends=[];
const transport={whatsappConfig:()=>({missing:[],updateTemplateValid:true,phoneNumberId:"synthetic-sender",origin:"https://memorica.example"}),sendWhatsAppUpdateNotification:async payload=>{sends.push(payload);return "wamid.test."+sends.length;},WhatsAppSendError:class extends Error{}};
function load(file){
  const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;
  const mod={exports:{}};cache.set(name,mod);
  const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(id=>{
    if(id==="./whatsapp" || id==="@/lib/whatsapp") return transport;
    if(id==="@/lib/auth")return {getAuthenticatedUserFromCookies:async()=>currentUser};
    if(id.startsWith("@/"))return load(path.resolve("src",id.slice(2)+".ts"));
    if(id.startsWith("."))return load(path.resolve(path.dirname(name),id+".ts"));
    return require(id);
  },mod,mod.exports);return mod.exports;
}
(async()=>{
 database.setup(); const {prisma}=load("src/lib/prisma.ts");
 try {
  const {createWedding,getWeddingAccess,mapWeddingToDTO}=load("src/lib/db.ts");
  const {normalizeEventSetup}=load("src/lib/event-setup.ts");
  const {getEligibleUpdateRecipients,broadcastEventUpdate}=load("src/lib/whatsapp-updates.ts");
  const {getSocialHubData,createSocialPost}=load("src/lib/social.ts");
  const publicRoute=load("src/lib/routes/invite/[slug]/route.ts");
  const updatesRoute=load("src/lib/routes/weddings/[id]/updates/route.ts");
  const workspaceRoute=load("src/lib/routes/weddings/[id]/route.ts");
  const socialRoute=load("src/app/api/weddings/[id]/social/route.ts");
  const media=load("src/lib/routes/media/route.ts");
  const owner=await prisma.user.create({data:{name:"Owner",email:"access-owner@example.com",googleSub:"access-owner",whatsappPhone:"+919876543201",whatsappConsentAt:new Date()}});
  const event=await createWedding({ownerUserId:owner.id,eventType:"Wedding",eventTitle:"Access test",date:"2027-02-14",endDate:"2027-02-15",venue:"Test venue"});
  const card=await prisma.eventAsset.create({data:{weddingId:event.id,name:"card.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217])}});
  const photo=await prisma.eventAsset.create({data:{weddingId:event.id,name:"private.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217]),scope:"social"}});
  await prisma.wedding.update({where:{id:event.id},data:{setupDetails:JSON.stringify(normalizeEventSetup({groomName:"Test Groom",brideName:"Test Bride",card:{id:card.id,name:card.name,mime:card.mime}}))}});
  const people={}; let index=2;
  for(const [key,status,optIn] of [["yes","yes",true],["maybe","maybe",true],["no","no",true],["pending","pending",true],["unconsented","yes",false],["coadmin","no",true],["race","yes",true],["optout","yes",true]]){
   const phone="+9198765432"+String(index++).padStart(2,"0");
   const user=await prisma.user.create({data:{name:key,email:key+"@access.example.com",googleSub:"access-"+key,whatsappPhone:phone,whatsappConsentAt:optIn?new Date():null}});
   const guest=await prisma.guest.create({data:{weddingId:event.id,name:key,phone,linkedUserId:user.id,inviteToken:"access-"+key,rsvpStatus:status,accessStatus:"approved",rsvpUpdatedAt:status==="pending"?null:new Date()}});
   await prisma.eventMembership.create({data:{weddingId:event.id,userId:user.id,role:key==="coadmin"?"co_admin":"guest",membershipStatus:"active",linkedGuestId:guest.id}});
   people[key]={user,guest};
  }
  await prisma.guest.create({data:{weddingId:event.id,name:"Owner",phone:owner.whatsappPhone,linkedUserId:owner.id,inviteToken:"access-owner",rsvpStatus:"maybe"}});
  await prisma.whatsAppRecipientState.create({data:{senderPhoneNumberId:"synthetic-sender",recipient:people.optout.user.whatsappPhone,optedOut:true}});
  // An older duplicate Yes must not override the chosen No/Maybe RSVP.
  await prisma.guest.create({data:{weddingId:event.id,name:"Old duplicate",linkedUserId:people.no.user.id,phone:people.no.user.whatsappPhone,inviteToken:"duplicate-old-yes",rsvpStatus:"yes",rsvpUpdatedAt:new Date(0)}});
  for(const key of ["pending","no","maybe"]){
   currentUser=people[key].user;
   const access=await getWeddingAccess(event.id,currentUser.id);
   assert.equal(access.canAccessSocial,false,key);assert.equal(access.canViewUpdates,false,key);
   assert.equal((await socialRoute.GET(new NextRequest("https://memorica.example/api/weddings/"+event.id+"/social"),{params:{id:event.id}})).status,403);
   assert.equal((await updatesRoute.GET(new NextRequest("https://memorica.example/api/weddings/"+event.id+"/updates"),{params:{id:event.id}})).status,403);
   assert.equal((await workspaceRoute.GET(new NextRequest("https://memorica.example/api/weddings/"+event.id),{params:{id:event.id}})).status,403);
   assert.equal((await publicRoute.GET(new NextRequest("https://memorica.example/api/invite/"+event.slug),{params:{slug:event.slug}})).status,200);
   assert.equal((await media.read(card.id)).status,200);assert.equal((await media.read(photo.id)).status,404);
   await assert.rejects(createSocialPost({weddingIdOrSlug:event.id,authorUserId:currentUser.id,space:"social",kind:"wish",content:"blocked"}),/Forbidden/);
  }
  for(const user of [owner,people.coadmin.user]){
   const access=await getWeddingAccess(event.id,user.id);
   assert.equal(access.canManage,true);assert.equal(access.canAccessSocial,true);assert.equal(access.canViewUpdates,true);assert.equal(access.canAccessFinances,true);assert.equal(access.canAccessFamily,true);
  }
  assert.equal((await getWeddingAccess(event.id,people.yes.user.id)).canAccessSocial,true);
  assert.equal((await getSocialHubData(event.id,people.yes.user.id)).canManage,false);
  const wedding=mapWeddingToDTO(await prisma.wedding.findUnique({where:{id:event.id}}));
  const eligible=await getEligibleUpdateRecipients(wedding);
  assert.deepEqual(eligible.map(row=>row.name).sort(),["Owner","coadmin","race","yes"]);
  const update=await prisma.eventUpdate.create({data:{weddingId:event.id,authorUserId:owner.id,textContent:"Test update",publicationStatus:"published"}});
  const originalCreate=prisma.whatsAppUpdateNotification.create.bind(prisma.whatsAppUpdateNotification);
  prisma.whatsAppUpdateNotification.create=async args=>{
   const row=await originalCreate(args);
   if(args.data.guestId===people.race.guest.id) await prisma.guest.update({where:{id:people.race.guest.id},data:{rsvpStatus:"maybe"}});
   return row;
  };
  const result=await broadcastEventUpdate({wedding,update:{...update,createdAt:update.createdAt.toISOString(),updatedAt:update.updatedAt.toISOString()}});
  assert.equal(result.accepted,3);assert.deepEqual(sends.map(row=>row.name).sort(),["Owner","coadmin","yes"]);
  assert.equal((await prisma.whatsAppUpdateNotification.findUnique({where:{updateId_guestId:{updateId:update.id,guestId:people.race.guest.id}}})).status,"cancelled");
  await prisma.guest.update({where:{id:people.yes.guest.id},data:{rsvpStatus:"no"}});
  assert.equal((await getWeddingAccess(event.id,people.yes.user.id)).canAccessSocial,false);
  await prisma.guest.update({where:{id:people.maybe.guest.id},data:{rsvpStatus:"yes"}});
  assert.equal((await getWeddingAccess(event.id,people.maybe.user.id)).canViewUpdates,true);
  console.log("PASS: only Yes unlocks feed, updates and private media; public invitation stays open; owners/co-admins retain all permissions; duplicate Yes cannot bypass No; broadcast consent/opt-outs and last-moment RSVP changes enforced. All sends simulated.");
 } finally { await prisma.$disconnect();await database.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
