const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const {NextRequest}=require("next/server");
const database=require("./helpers/database.cjs").testDatabase("approvals"),cache=new Map();let currentUser=null;
function load(file){const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;const mod={exports:{}};cache.set(name,mod);const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;new Function("require","module","exports",code)(id=>{if(id==="@/lib/auth")return{getAuthenticatedUserFromCookies:async()=>currentUser};if(id.startsWith("@/"))return load(path.resolve("src",id.slice(2)+".ts"));if(id.startsWith("."))return load(path.resolve(path.dirname(name),id+".ts"));return require(id);},mod,mod.exports);return mod.exports;}
(async()=>{
 database.setup();const {prisma}=load("src/lib/prisma.ts");
 try{
  Object.assign(process.env,{WHATSAPP_PHONE_NUMBER_ID:"123456789",WHATSAPP_ACCESS_TOKEN:"synthetic-test-only",WHATSAPP_API_VERSION:"v25.0",MEMORICA_PUBLIC_URL:"https://memorica.example",WHATSAPP_APPROVAL_TEMPLATE:"memorica_guest_access_approved",WHATSAPP_APPROVAL_TEMPLATE_LANGUAGE:"en_US",WHATSAPP_APPROVAL_TEMPLATE_APPROVED:"false"});
  process.env.WHATSAPP_NOTIFICATIONS_START_AT=new Date(Date.now()-24*60*60*1000).toISOString();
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

  // Pending or declined requests never produce notification records.
  const declinedUser=await makeUser("PendingDecline","+919876543230");
  await rsvp.submitSignedInRsvp(declinedUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true});
  const declinedGuest=await prisma.guest.findFirst({where:{weddingId:event.id,linkedUserId:declinedUser.id}});
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:declinedGuest.id}}),0,"Pending requests are never notified");
  await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[declinedGuest.id],decision:"decline"});
  assert.equal((await prisma.guest.findUnique({where:{id:declinedGuest.id}})).accessStatus,"declined");
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:declinedGuest.id}}),0,"Declined requests are never notified");

  // Notification preparation failure cannot roll back the access decision, and
  // a repeated approval click retries idempotently.
  const outageUser=await makeUser("OutageGuest","+919876543231");
  await rsvp.submitSignedInRsvp(outageUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true});
  const outageGuest=await prisma.guest.findFirst({where:{weddingId:event.id,linkedUserId:outageUser.id}});
  const originalCreateMany=prisma.guestApprovalNotification.createMany.bind(prisma.guestApprovalNotification);
  prisma.guestApprovalNotification.createMany=async()=>{throw new Error("simulated notification outage");};
  try {
    await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[outageGuest.id],decision:"approve"});
  } finally {
    prisma.guestApprovalNotification.createMany=originalCreateMany;
  }
  assert.equal((await db.getWeddingAccess(event.id,outageUser.id)).canAccessSocial,true,"Approval survives notification preparation failure");
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:outageGuest.id}}),0);
  await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[outageGuest.id],decision:"approve"});
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:outageGuest.id}}),1,"Repeated approval retries a missing notification once");
  await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[outageGuest.id],decision:"approve"});
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:outageGuest.id}}),1,"Repeated approval never duplicates notifications");


  // Host-triggered retry recovers failed preparation without changing access,
  // RSVP or approvalVersion, and it never calls the messaging transport.
  process.env.WHATSAPP_APPROVAL_TEMPLATE_APPROVED="false";
  const retryUser=await makeUser("RetryGuest","+919876543232");
  await rsvp.submitSignedInRsvp(retryUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true});
  const retryGuest=await prisma.guest.findFirstOrThrow({where:{weddingId:event.id,linkedUserId:retryUser.id}});
  prisma.guestApprovalNotification.createMany=async()=>{throw new Error("simulated notification outage");};
  try {
    await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[retryGuest.id],decision:"approve"});
  } finally {
    prisma.guestApprovalNotification.createMany=originalCreateMany;
  }
  assert.equal((await db.getWeddingAccess(event.id,retryUser.id)).canAccessSocial,true,"Approval succeeds while preparation fails");
  assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:retryGuest.id}}),0);
  const beforeRetry=await prisma.guest.findUniqueOrThrow({where:{id:retryGuest.id}});
  assert.equal(beforeRetry.accessStatus,"approved");
  assert.equal(beforeRetry.rsvpStatus,"yes");
  const approvalVersion=beforeRetry.approvalVersion;
  const originalFetch=global.fetch;let fetchCalls=0;
  global.fetch=async()=>{fetchCalls++;throw new Error("Retry must not send a WhatsApp message");};
  const retryPost=guestId=>api.POST(new NextRequest("https://memorica.example/api/weddings/"+event.id+"/approvals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"retry_notification",guestId})}),{params:{id:event.id}});
  try {
    currentUser=owner;
    const listedBefore=await api.GET(new NextRequest("https://memorica.example/api/weddings/"+event.id+"/approvals"),{params:{id:event.id}});
    const listedBeforeBody=await listedBefore.json();
    const missing=listedBeforeBody.requests.find(row=>row.id===retryGuest.id);
    assert.equal(missing.notification,null);
    assert.equal(missing.notificationEligible,true);
    assert.equal(missing.notificationNeedsPreparation,true,"Approved eligible guest without a current notification exposes retry readiness");
    currentUser=guest;
    let response=await retryPost(retryGuest.id);
    assert.equal(response.status,403,"Only the owner or an authorized co-admin can retry notification preparation");
    currentUser=coadmin;
    response=await retryPost(retryGuest.id);
    assert.equal(response.status,200);
    let body=await response.json();
    assert.equal(body.retry.status,"prepared");
    assert.equal(body.retry.notificationStatus,"waiting_configuration");
    assert.equal(fetchCalls,0,"Retries prepare records only and never send");
    const listed=body.requests.find(row=>row.id===retryGuest.id);
    assert.equal(listed.notification.status,"waiting_configuration");
    assert.equal(listed.notificationNeedsPreparation,false);
    const preparedRow=await prisma.guestApprovalNotification.findUniqueOrThrow({where:{guestId_approvalVersion:{guestId:retryGuest.id,approvalVersion}}});
    assert.equal(preparedRow.status,"waiting_configuration");
    const afterRetry=await prisma.guest.findUniqueOrThrow({where:{id:retryGuest.id}});
    assert.equal(afterRetry.accessStatus,"approved");
    assert.equal(afterRetry.rsvpStatus,"yes");
    assert.equal(afterRetry.approvalVersion,approvalVersion,"Retry never changes the approval version");
    currentUser=owner;
    response=await retryPost(retryGuest.id);
    body=await response.json();
    assert.equal(body.retry.status,"already_prepared");
    assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:retryGuest.id}}),1,"Existing notification is not duplicated or reset");
    await prisma.guestApprovalNotification.update({where:{id:preparedRow.id},data:{status:"delivered"}});
    response=await retryPost(retryGuest.id);
    body=await response.json();
    assert.equal(body.retry.status,"already_prepared");
    assert.equal(body.retry.notificationStatus,"delivered");
    assert.equal((await prisma.guestApprovalNotification.findUniqueOrThrow({where:{id:preparedRow.id}})).status,"delivered","Processed notifications are never reset by retry");
    assert.equal(afterRetry.approvalVersion,approvalVersion);

    // Concurrent retries collapse onto the unique (guestId, approvalVersion) row.
    const raceUser=await makeUser("RetryRace","+919876543233");
    await rsvp.submitSignedInRsvp(raceUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true});
    const raceGuest=await prisma.guest.findFirstOrThrow({where:{weddingId:event.id,linkedUserId:raceUser.id}});
    prisma.guestApprovalNotification.createMany=async()=>{throw new Error("simulated notification outage");};
    try {
      await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[raceGuest.id],decision:"approve"});
    } finally {
      prisma.guestApprovalNotification.createMany=originalCreateMany;
    }
    const raceVersion=(await prisma.guest.findUniqueOrThrow({where:{id:raceGuest.id}})).approvalVersion;
    const raceResults=await Promise.all([retryPost(raceGuest.id),retryPost(raceGuest.id)]);
    const raceBodies=await Promise.all(raceResults.map(result=>result.json()));
    assert.deepEqual(raceBodies.map(result=>result.retry.status).sort(),["already_prepared","prepared"]);
    assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:raceGuest.id,approvalVersion:raceVersion}}),1,"Concurrent retries create one notification record");
    assert.equal(fetchCalls,0);

    // Ineligible approved guests are rejected without creating a record.
    const noConsentUser=await makeUser("NoConsentRetry","+919876543234");
    await rsvp.submitSignedInRsvp(noConsentUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:false});
    const noConsentGuest=await prisma.guest.findFirstOrThrow({where:{weddingId:event.id,linkedUserId:noConsentUser.id}});
    await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[noConsentGuest.id],decision:"approve"});
    assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:noConsentGuest.id}}),0);
    const noConsentBefore=await prisma.guest.findUniqueOrThrow({where:{id:noConsentGuest.id}});
    response=await retryPost(noConsentGuest.id);
    body=await response.json();
    assert.equal(body.retry.status,"no_longer_eligible");
    assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:noConsentGuest.id}}),0);
    const noConsentAfter=await prisma.guest.findUniqueOrThrow({where:{id:noConsentGuest.id}});
    assert.equal(noConsentAfter.approvalVersion,noConsentBefore.approvalVersion);
    assert.equal(noConsentAfter.accessStatus,"approved");

    // A preparation error is reported honestly, not as success.
    const failRetryUser=await makeUser("RetryFail","+919876543235");
    await rsvp.submitSignedInRsvp(failRetryUser.id,event.slug,{rsvpStatus:"yes",arrivalLater:true,whatsappOptIn:true});
    const failRetryGuest=await prisma.guest.findFirstOrThrow({where:{weddingId:event.id,linkedUserId:failRetryUser.id}});
    prisma.guestApprovalNotification.createMany=async()=>{throw new Error("simulated notification outage");};
    try {
      await approval.reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[failRetryGuest.id],decision:"approve"});
      response=await retryPost(failRetryGuest.id);
      body=await response.json();
      assert.equal(body.retry.status,"preparation_failed","Retry errors are not reported as prepared");
      assert.equal(await prisma.guestApprovalNotification.count({where:{guestId:failRetryGuest.id}}),0);
      const failGuest=await prisma.guest.findUniqueOrThrow({where:{id:failRetryGuest.id}});
      assert.equal(failGuest.accessStatus,"approved");
    } finally {
      prisma.guestApprovalNotification.createMany=originalCreateMany;
    }
    assert.equal(fetchCalls,0,"No real WhatsApp transport call was made during any retry");
  } finally {
    global.fetch=originalFetch;
    currentUser=owner;
  }

  console.log("PASS: common-link RSVP is single and pending; host/co-admin review, private-media gating, concurrent approval/outbox dedupe, configuration gate, early delivery reports, revocation, attendance changes, consent/phone changes and account conflicts; pending/declined requests are never notified and approval survives notification failures; host retry recovers preparation without changing access/version, dedupes concurrent retries, rejects unauthorized/ineligible guests and never sends. All sends simulated.");
 }finally{await prisma.$disconnect();await database.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
