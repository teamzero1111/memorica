const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const {NextRequest}=require("next/server");
const database=require("./helpers/database.cjs").testDatabase("approvals"),cache=new Map();let currentUser=null;
function load(file){const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;const mod={exports:{}};cache.set(name,mod);const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;new Function("require","module","exports",code)(id=>{if(id==="@/lib/auth")return{getAuthenticatedUserFromCookies:async()=>currentUser};if(id.startsWith("@/"))return load(path.resolve("src",id.slice(2)+".ts"));if(id.startsWith("."))return load(path.resolve(path.dirname(name),id+".ts"));return require(id);},mod,mod.exports);return mod.exports;}
(async()=>{
 database.setup();const {prisma}=load("src/lib/prisma.ts");
 try{
  Object.assign(process.env,{WHATSAPP_PHONE_NUMBER_ID:"123456789",WHATSAPP_ACCESS_TOKEN:"synthetic-test-only",WHATSAPP_API_VERSION:"v25.0",MEMORICA_PUBLIC_URL:"https://memorica.example",WHATSAPP_APPROVAL_TEMPLATE:"memorica_guest_access_approved",WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE:"en_US",WHATSAPP_APPROVAL_TEMPLATE_APPROVED:"false"});
  const db=load("src/lib/db.ts"),rsvp=load("src/lib/guest-rsvp.ts"),approval=load("src/lib/guest-approvals.ts"),outbox=load("src/lib/whatsapp-approvals.ts"),delivery=load("src/lib/whatsapp-delivery.ts");
  const api=load("src/app/api/weddings/[id]/approvals/route.ts"),invite=load("src/lib/routes/invite/[slug]/route.ts"),media=load("src/lib/routes/media/route.ts");
  const owner=await prisma.user.create({data:{name:"Host",email:"approval-host@gmail.com",googleSub:"approval-host"}});
  const event=await db.createWedding({ownerUserId:owner.id,eventType:"Wedding",eventTitle:"Approval wedding",date:"2027-02-14",endDate:"2027-02-15",venue:"Test venue"});
  const card=await prisma.eventAsset.create({data:{weddingId:event.id,name:"card.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217])}}),privatePhoto=await prisma.eventAsset.create({data:{weddingId:event.id,name:"private.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217]),scope:"social"}});
  await prisma.wedding.update({where:{id:event.id},data:{setupDetails:JSON.stringify(load("src/lib/event-setup.ts").normalizeEventSetup({groomName:"Test Groom",brideName:"Test Bride",card:{id:card.id,name:card.name,mime:card.mime}}))}});
  const makeUser=async(name,phone)=>prisma.user.create({data:{name,email:name+"@approval.example.com",googleSub:"approval-"+name,whatsappPhone:phone}});
  const guest=await makeUser("Guest","+919876543210"),other=await makeUser("Other","+919876543211"),coadmin=await makeUser("CoAdmin","+919876543212");
  await prisma.eventMembership.create({data:{weddingId:event.id,userId:coadmin.id,role:"co_admin"}});
  const results=await Promise.all([rsvp.submitSignedInRsvp(guest.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true}),rsvp.submitSignedInRsvp(guest.id,event.id,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true})]);
  const id=results[0].guest.id;assert.equal(results[1].guest.id,id,"Concurrent common-link RSVPs share one canonical guest");assert.equal(await prisma.guest.count({where:{weddingId:event.id,linkedUserId:guest.id}}),1);
  assert.equal((await db.getWeddingAccess(event.id,guest.id)).canAccessSocial,false,"Yes does not approve access");assert.equal((await approval.listGuestApprovals(event.id,owner.id)).pendingCount,1);
  currentUser=guest;assert.equal((await media.read(privatePhoto.id)).status,404);assert.equal((await media.read(card.id)).status,200);
  await assert.rejects(approval.reviewGuestApprovals({eventId:event.id,actorId:guest.id,guestIds:[id],decision:"approve"}),/owner or a co-admin/);
  assert.equal((await api.GET(new NextRequest("https://memorica.example/api/weddings/"+event.id+"/approvals"),{params:{id:event.id}})).status,403);
  await rsvp.submitSignedInRsvp(other.id,event.slug,{rsvpStatus:"maybe"});assert.equal((await approval.listGuestApprovals(event.id,owner.id)).pendingCount,1,"Maybe does not request private access");
  await Promise.all([approval.reviewGuestApprovals({eventId:event.id,actorId:coadmin.id,guestIds:[id],decision:"approve"}),approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[id],decision:"approve"})]);
  assert.equal((await db.getWeddingAccess(event.id,guest.id)).canAccessSocial,true);assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:id}}),1,"Concurrent approvals create one notification");
  let notification=await prisma.guestApprovalNotification.findFirst({where:{guestId:id}});assert.equal(notification.status,"waiting_configuration");assert.equal((await outbox.runApprovalNotifications(async()=>{throw Error("Must not send")})).checked,0);
  process.env.WHATSAPP_APPROVAL_TEMPLATE_APPROVED="true";let sends=0;
  const transport=async(url,options)=>{sends++;const payload=JSON.parse(options.body);assert.equal(payload.template.components[0].parameters[0].text,"Guest");assert.equal(payload.template.components[1].parameters[0].text,event.slug+"/social");assert.equal(payload.template.name,"memorica_guest_access_approved");
   await delivery.applyDeliveryReports({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"123456789"},statuses:[{id:"wamid.approval.test",status:"read",timestamp:String(Math.floor(Date.now()/1000)),biz_opaque_callback_data:payload.biz_opaque_callback_data}]}}]}]});
   return new Response(JSON.stringify({messages:[{id:"wamid.approval.test"}]}),{status:200});};
  await Promise.all([outbox.runApprovalNotifications(transport),outbox.runApprovalNotifications(transport)]);assert.equal(sends,1);notification=await prisma.guestApprovalNotification.findUnique({where:{id:notification.id}});assert.equal(notification.status,"read","An early signed-report path cannot be overwritten by Accepted");
  await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[id],decision:"revoke"});assert.equal((await db.getWeddingAccess(event.id,guest.id)).canViewUpdates,false);
  await rsvp.submitSignedInRsvp(guest.id,event.slug,{rsvpStatus:"no"});await rsvp.submitSignedInRsvp(guest.id,event.slug,{rsvpStatus:"yes",arrivalLater:true});await db.linkUserToMatchingGuestRecords(guest);assert.equal((await db.getWeddingAccess(event.id,guest.id)).canAccessSocial,false,"Sign-in and Yes changes cannot override revocation");
  await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[id],decision:"approve"});await rsvp.submitSignedInRsvp(guest.id,event.slug,{rsvpStatus:"maybe"});await outbox.runApprovalNotifications(transport);assert.equal(sends,1,"Withdrawn attendance cancels queued notifications");
  assert.equal((await db.getWeddingAccess(event.id,guest.id)).canAccessSocial,false);await rsvp.submitSignedInRsvp(guest.id,event.slug,{rsvpStatus:"yes",arrivalLater:true});assert.equal((await db.getWeddingAccess(event.id,guest.id)).canAccessSocial,true,"A prior approval survives a temporary No/Maybe unless revoked");
  await db.saveUserWhatsAppNumber(guest.id,"+919876543219");assert.equal((await prisma.guest.findUnique({where:{id}})).whatsappConsentAt,null,"Number changes invalidate event permission");
  const conflict=await makeUser("SamePhone","+919876543219");await rsvp.submitSignedInRsvp(conflict.id,event.slug,{rsvpStatus:"yes",arrivalLater:true});assert.equal((await db.getWeddingAccess(event.id,conflict.id)).canAccessSocial,false,"Typing an approved guest's phone cannot inherit access");
  await db.resetGuestInvitationClaim({weddingId:event.id,actorUserId:owner.id,guestId:id});assert.equal((await prisma.guest.findUnique({where:{id}})).accessStatus,"pending","Resetting a claim also resets approval");
  assert.equal((await db.getWeddingAccess(event.id,owner.id)).canManage,true);assert.equal((await db.getWeddingAccess(event.id,coadmin.id)).canAccessSocial,true);
  console.log("PASS: common-link RSVP is single and pending; host/co-admin review, private-media gating, concurrent approval/outbox dedupe, configuration gate, early delivery reports, revocation, attendance changes, consent/phone changes and account conflicts. All sends simulated.");
 }finally{await prisma.$disconnect();await database.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
