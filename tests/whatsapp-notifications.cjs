const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), ts = require("typescript");
const database = require("./helpers/database.cjs").testDatabase("notifydelivery"), cache = new Map();
function load(file) {
  const name = path.resolve(file); if (cache.has(name)) return cache.get(name).exports;
  const mod = { exports: {} }; cache.set(name, mod);
  const code = ts.transpileModule(fs.readFileSync(name,"utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  new Function("require","module","exports",code)(id => {
    if (id.startsWith("@/")) return load(path.resolve("src",id.slice(2)+".ts"));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(name),id+".ts"));
    return require(id);
  },mod,mod.exports); return mod.exports;
}
(async()=>{
  database.setup(); const {prisma}=load("src/lib/prisma.ts");
  try {
    Object.assign(process.env, { WHATSAPP_PHONE_NUMBER_ID:"123456789",WHATSAPP_ACCESS_TOKEN:"synthetic-not-real", WHATSAPP_API_VERSION:"v27.0", MEMORICA_PUBLIC_URL:"https://memorica.example",
      WHATSAPP_INVITATION_TEMPLATE:"", WHATSAPP_NOTIFICATIONS_START_AT:new Date(Date.now()-3600000).toISOString(),
      WHATSAPP_UPDATE_TEMPLATE:"memorica_wedding_host_update", WHATSAPP_UPDATE_TEMPLATE_APPROVED:"true",
      WHATSAPP_POST_TEMPLATE:"memorica_wedding_timeline_post", WHATSAPP_POST_TEMPLATE_APPROVED:"true", WHATSAPP_TIMELINE_DELIVERY_ENABLED:"false" });
    const {runTimelineNotifications}=load("src/lib/whatsapp-timeline.ts"), {applyDeliveryReports}=load("src/lib/whatsapp-delivery.ts");
    const owner=await prisma.user.create({data:{name:"Host",email:"notify-host@example.com",googleSub:"notify-host"}});
    const user=await prisma.user.create({data:{name:"Guest",email:"notify-guest@example.com",googleSub:"notify-guest",whatsappPhone:"+919876543210"}});
    const event=await prisma.wedding.create({data:{ownerUserId:owner.id,slug:"notification-delivery-test",eventTitle:"Test Wedding",coupleNames:"Test Couple",eventType:"Wedding",date:new Date(Date.now()+86400000),venue:"Test venue"}});
    const consent=new Date();
    const guest=await prisma.guest.create({data:{weddingId:event.id,linkedUserId:user.id,name:"Guest",phone:user.whatsappPhone,inviteToken:"notification-guest",rsvpStatus:"yes",accessStatus:"approved",whatsappConsentAt:consent,whatsappConsentPhone:user.whatsappPhone}});
    await prisma.eventMembership.create({data:{weddingId:event.id,userId:user.id,role:"guest",linkedGuestId:guest.id}});
    async function job(kind="general_post",extra={}) {
      const update=kind==="host_update" ? await prisma.eventUpdate.create({data:{weddingId:event.id,authorUserId:owner.id,textContent:"Venue entrance has changed",category:"logistics"}}) : null;
      const post=await prisma.socialPost.create({data:{weddingId:event.id,authorUserId:owner.id,content:update?.textContent||"A new photo from your host",sourceUpdateId:update?.id}});
      return prisma.whatsAppUpdateNotification.create({data:{guestId:guest.id,recipient:user.whatsappPhone,consentAt:consent,postId:post.id,updateId:update?.id,kind,status:"prepared",targetPath:`/events/${event.slug}/posts/${post.id}`,...extra}});
    }
    let sends=0;
    const transport=async(url,options)=>{
      sends++; const payload=JSON.parse(options.body), id="wamid.notification."+sends;
      assert.equal(url,"https://graph.facebook.com/v27.0/123456789/messages");
      assert.equal(payload.to,"919876543210");
      const parameters=payload.template.components[0].parameters;
      assert.equal(parameters.length,payload.template.name==="memorica_wedding_host_update"?4:3);
      assert.match(parameters.at(-1).text,/^https:\/\/memorica\.example\/events\/notification-delivery-test\/posts\//);
      if(payload.template.name==="memorica_wedding_timeline_post" && sends<=2) await applyDeliveryReports({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"123456789"},statuses:[{id,status:"read",timestamp:String(Math.floor(Date.now()/1000)),biz_opaque_callback_data:payload.biz_opaque_callback_data}]}}]}]});
      return new Response(JSON.stringify({messages:[{id}]}));
    };
    const general=await job(), utility=await job("host_update");
    assert.equal((await runTimelineNotifications(transport)).checked,0,"Default switch prevents delivery");
    process.env.WHATSAPP_TIMELINE_DELIVERY_ENABLED="true";
    await Promise.all([runTimelineNotifications(transport),runTimelineNotifications(transport)]);
    assert.equal(sends,2,"Concurrent workers claim each record only once");
    const delivered=await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:general.id}});
    assert.equal(delivered.status,"read","Early webhook cannot be overwritten by Accepted");
    assert.equal(delivered.senderPhoneNumberId,"123456789");
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:utility.id}})).status,"accepted");
    await runTimelineNotifications(transport); assert.equal(sends,2,"Accepted and Read are never resent");

    const revoked=await job(); await prisma.guest.update({where:{id:guest.id},data:{accessStatus:"revoked"}});
    await runTimelineNotifications(transport); assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:revoked.id}})).status,"cancelled");
    await prisma.guest.update({where:{id:guest.id},data:{accessStatus:"approved"}});
    const changedConsent=await job(); await prisma.guest.update({where:{id:guest.id},data:{whatsappConsentAt:new Date(consent.getTime()+1)}});
    await runTimelineNotifications(transport); assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:changedConsent.id}})).status,"cancelled");
    await prisma.guest.update({where:{id:guest.id},data:{whatsappConsentAt:consent}});
    const old=await job("general_post",{createdAt:new Date(Date.now()-7200000)});
    const stale=await job("general_post",{status:"sending",attemptToken:"a".repeat(64),updatedAt:new Date(Date.now()-600000)});
    await runTimelineNotifications(transport);
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:old.id}})).status,"cancelled","Do not send jobs from before activation");
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:stale.id}})).status,"unconfirmed");
    assert.equal(sends,2);

    const uncertain=await job(); await runTimelineNotifications(async()=>{throw Error("timeout");});
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:uncertain.id}})).status,"unconfirmed");
    await runTimelineNotifications(transport); assert.equal(sends,2,"Unknown outcomes are never retried");
    const failed=await job(); await runTimelineNotifications(async()=>new Response(JSON.stringify({error:{code:132000}}),{status:400}));
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:failed.id}})).status,"failed");
    const serverUnknown=await job();await runTimelineNotifications(async()=>new Response(JSON.stringify({error:{code:2}}),{status:503}));
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:serverUnknown.id}})).status,"unconfirmed","A provider server error has an uncertain send result");

    process.env.WHATSAPP_POST_TEMPLATE_APPROVED="false";
    const pending=await job(); await runTimelineNotifications(transport);
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:pending.id}})).status,"prepared","Unapproved general-post template is held");
    process.env.WHATSAPP_POST_TEMPLATE_APPROVED="true";
    await prisma.whatsAppRecipientState.create({data:{senderPhoneNumberId:"123456789",recipient:user.whatsappPhone,blockedUntil:new Date(Date.now()+3600000)}});
    await runTimelineNotifications(transport);assert.equal(sends,2,"Marketing cooldown is respected across posts");
    await prisma.whatsAppRecipientState.update({where:{senderPhoneNumberId_recipient:{senderPhoneNumberId:"123456789",recipient:user.whatsappPhone}},data:{blockedUntil:null}});
    await runTimelineNotifications(transport);assert.equal(sends,3);
    const pendingRow=await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:pending.id}});
    await applyDeliveryReports({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:"123456789"},statuses:[{id:pendingRow.messageId,status:"failed",timestamp:String(Math.floor(Date.now()/1000)),errors:[{code:131050}]}]}}]}]});
    assert.equal((await prisma.whatsAppRecipientState.findUniqueOrThrow({where:{senderPhoneNumberId_recipient:{senderPhoneNumberId:"123456789",recipient:user.whatsappPhone}}})).optedOut,true,"Notification opt-out reports stop future sends");
    const optout=await job();await runTimelineNotifications(transport);assert.equal(sends,3);
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:optout.id}})).status,"cancelled");
    // Utility information can originate from a direct post or a general-category announcement.
    await prisma.whatsAppRecipientState.update({where:{senderPhoneNumberId_recipient:{senderPhoneNumberId:"123456789",recipient:user.whatsappPhone}},data:{optedOut:false}});
    const {preparePostNotificationIntents}=load("src/lib/whatsapp-updates.ts");
    for (const mirrored of [false,true]) {
      const update=mirrored ? await prisma.eventUpdate.create({data:{weddingId:event.id,authorUserId:owner.id,textContent:"Wear emerald for the ceremony",category:"announcement"}}) : null;
      const post=await prisma.socialPost.create({data:{weddingId:event.id,authorUserId:owner.id,content:"Wear emerald for the ceremony",sourceUpdateId:update?.id}});
      const prepared=await preparePostNotificationIntents({wedding:event,postId:post.id,updateId:update?.id,category:update?.category,requested:true,eventInformationUpdate:true});
      assert.equal(prepared.kind,"host_update");
      await runTimelineNotifications(transport);
      const row=await prisma.whatsAppUpdateNotification.findFirstOrThrow({where:{postId:post.id}});
      assert.equal(row.status,"accepted");
      assert.equal(row.templateName,"memorica_wedding_host_update");
    }
    assert.equal(sends,5,"Both informational publishing paths use the Utility payload");
    // Immediate dispatch is scoped to one post, including stale-send cleanup.
    const unrelated=await job();
    const unrelatedStale=await job("general_post",{status:"sending",attemptToken:"b".repeat(64),updatedAt:new Date(Date.now()-600000)});
    const targeted=await job("host_update");
    for(let i=0;i<7;i++) {
      const phone="+91987654010"+i;
      const u=await prisma.user.create({data:{name:"Parallel "+i,email:`parallel${i}@example.com`,googleSub:`parallel${i}`,whatsappPhone:phone}});
      const g=await prisma.guest.create({data:{weddingId:event.id,linkedUserId:u.id,name:u.name,phone,inviteToken:`parallel-${i}`,rsvpStatus:"yes",accessStatus:"approved",whatsappConsentAt:consent,whatsappConsentPhone:phone}});
      await prisma.eventMembership.create({data:{weddingId:event.id,userId:u.id,role:"guest",linkedGuestId:g.id}});
      await prisma.whatsAppUpdateNotification.create({data:{guestId:g.id,recipient:phone,consentAt:consent,postId:targeted.postId,updateId:targeted.updateId,kind:"host_update",status:"prepared",targetPath:targeted.targetPath}});
    }
    let active=0,maxActive=0;const recipients=new Set();
    const parallelTransport=async(_url,options)=>{
      const payload=JSON.parse(options.body);assert.equal(recipients.has(payload.to),false,"Concurrent workers must never send twice to a guest");recipients.add(payload.to);
      active++;maxActive=Math.max(maxActive,active);
      await new Promise(resolve=>setTimeout(resolve,10));active--;
      return new Response(JSON.stringify({messages:[{id:"wamid.parallel."+payload.to}]}));
    };
    await Promise.all([runTimelineNotifications(parallelTransport,{postId:targeted.postId,concurrency:3}),runTimelineNotifications(parallelTransport,{postId:targeted.postId,concurrency:3})]);
    assert.equal(recipients.size,8);assert.ok(maxActive>1 && maxActive<=6,"Provider work is bounded and parallel");
    assert.equal(await prisma.whatsAppUpdateNotification.count({where:{postId:targeted.postId,status:"accepted"}}),8);
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:unrelated.id}})).status,"prepared","Do not send unrelated posts");
    assert.equal((await prisma.whatsAppUpdateNotification.findUniqueOrThrow({where:{id:unrelatedStale.id}})).status,"sending","Targeted cleanup cannot affect another post");
    // Activate general delivery independently and discard a recent backlog.
    delete process.env.WHATSAPP_NOTIFICATIONS_START_AT;
    process.env.WHATSAPP_POST_NOTIFICATIONS_START_AT = new Date().toISOString();
    const beforeActivation = await job("general_post", { createdAt: new Date(Date.now() - 60_000) });
    const afterActivation = await job("general_post");
    const inactiveUtility = await job("host_update");
    const getStatus = async row => (await prisma.whatsAppUpdateNotification.findUniqueOrThrow({ where: { id: row.id } })).status;
    const sendsBeforeActivation = sends;
    await runTimelineNotifications(transport);
    assert.equal(await getStatus(beforeActivation), "cancelled");
    assert.equal(await getStatus(afterActivation), "accepted");
    assert.equal(await getStatus(inactiveUtility), "prepared");
    assert.equal(sends, sendsBeforeActivation + 1, "Only a new general post reaches Meta after activation");

    process.env.WHATSAPP_UPDATE_NOTIFICATIONS_START_AT = new Date().toISOString();
    const earlierAnnouncement = await job("host_update", { createdAt: new Date(Date.now() - 60_000) });
    const newAnnouncement = await job("host_update");
    const legacyAnnouncement = await job("general_post");
    await prisma.socialPost.update({ where: { id: legacyAnnouncement.postId }, data: { kind: "announcement" } });
    for (const row of [earlierAnnouncement, newAnnouncement, legacyAnnouncement]) {
      await runTimelineNotifications(transport, { postId: row.postId });
    }
    assert.equal(await getStatus(earlierAnnouncement), "cancelled");
    const newRow = await prisma.whatsAppUpdateNotification.findUniqueOrThrow({ where: { id: newAnnouncement.id } });
    assert.equal(newRow.status, "accepted");
    assert.equal(newRow.templateName, "memorica_wedding_host_update");
    assert.equal(await getStatus(legacyAnnouncement), "cancelled");
    assert.equal(sends, sendsBeforeActivation + 2, "Only the new announcement reaches the Utility sender");

    console.log("PASS: template/config gates, independent notification setup, concurrent claims, post links/payloads, strict eligibility, consent changes, activation cutoff, stale/ambiguous sends, early webhooks and provider opt-outs/cooldowns. All sends mocked.");
  } finally { await prisma.$disconnect(); await database.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
