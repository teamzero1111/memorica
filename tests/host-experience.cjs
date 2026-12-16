const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {NextRequest}=require('next/server');const db=require('./helpers/database.cjs').testDatabase('hostexperience'),cache=new Map();let currentUser=null;
function load(file){const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;const m={exports:{}};cache.set(name,m);const code=ts.transpileModule(fs.readFileSync(name,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(id=>{if(id==='@/lib/auth')return {getAuthenticatedUserFromCookies:async()=>currentUser};if(id.startsWith('@/'))return load(path.resolve('src',id.slice(2)+'.ts'));if(id.startsWith('.'))return load(path.resolve(path.dirname(name),id+'.ts'));return require(id);},m,m.exports);return m.exports;}
(async()=>{db.setup();const {prisma:p}=load('src/lib/prisma.ts');try{
  const {summarizeDeliveries}=load('src/lib/notification-status.ts');
  const statuses=['prepared','sending','accepted','sent','delivered','read','failed','unconfirmed','cancelled','unexpected'];
  const summary=summarizeDeliveries(statuses.map(status=>({status,updatedAt:new Date()})),true);
  assert.equal(summary.counts.delivered,2);assert.equal(summary.counts.accepted,1);assert.equal(summary.counts.unknown,1);assert.equal(Object.values(summary.counts).reduce((a,b)=>a+b,0),10,'Every record is counted once; Accepted and unknown are not Delivered');
  const owner=await p.user.create({data:{name:'Owner',email:'owner@host.test',googleSub:'host-owner'}});
  const co=await p.user.create({data:{name:'Co-admin',email:'co@host.test',googleSub:'host-co'}});
  const outsider=await p.user.create({data:{name:'Other',email:'other@host.test',googleSub:'host-other'}});
  const wedding=await p.wedding.create({data:{ownerUserId:owner.id,eventTitle:'Host UX Wedding',slug:'host-ux-test',coupleNames:'Arjun & Tara',eventType:'Wedding',date:new Date(Date.now()+86400000),venue:'Jaipur'}});
  await p.eventMembership.create({data:{weddingId:wedding.id,userId:co.id,role:'co_admin'}});
  const event2=await p.wedding.create({data:{ownerUserId:outsider.id,eventTitle:'Other Wedding',slug:'other-ux-test',coupleNames:'Other Couple',date:new Date(),venue:'Elsewhere'}});
  const update=await p.eventUpdate.create({data:{weddingId:wedding.id,authorUserId:owner.id,textContent:'Ceremony entrance',category:'logistics'}});
  const post=await p.socialPost.create({data:{weddingId:wedding.id,authorUserId:owner.id,kind:'announcement',content:'Ceremony entrance',sourceUpdateId:update.id}});
  const guests=[];for(let i=0;i<statuses.length;i++){
    const u=await p.user.create({data:{name:'Guest '+i,email:`guest${i}@host.test`,googleSub:`host-guest-${i}`,whatsappPhone:`+9198765432${String(i).padStart(2,'0')}`}});
    const g=await p.guest.create({data:{weddingId:wedding.id,linkedUserId:u.id,name:u.name,phone:u.whatsappPhone,rsvpStatus:'yes',accessStatus:i===0?'pending':'approved',accessRequestedAt:new Date(),rsvpUpdatedAt:new Date(),whatsappConsentAt:new Date(),whatsappConsentPhone:u.whatsappPhone,addedByUserId:i===0?co.id:owner.id}});
    await p.eventMembership.create({data:{weddingId:wedding.id,userId:u.id,role:'guest',linkedGuestId:g.id}});guests.push({g,u});
    await p.whatsAppUpdateNotification.create({data:{guestId:g.id,postId:i===0?null:post.id,updateId:i===0?update.id:null,recipient:u.whatsappPhone,consentAt:new Date(),kind:'host_update',status:statuses[i],error:i===6?'The provider rejected this notification.':null}});
  }
  // Older duplicate Yes must not override the account's chosen No RSVP.
  await p.guest.update({where:{id:guests[1].g.id},data:{rsvpStatus:'no'}});
  const duplicate=await p.guest.create({data:{weddingId:wedding.id,linkedUserId:guests[1].u.id,name:'Stale duplicate Yes',rsvpStatus:'yes',accessStatus:'approved',rsvpUpdatedAt:new Date(Date.now()+86400000)}});
  const legacy=await p.guest.create({data:{weddingId:wedding.id,name:'Earlier guest',phone:'+919876540000'}});
  await p.guest.create({data:{weddingId:wedding.id,linkedUserId:co.id,name:co.name,rsvpStatus:'yes',accessStatus:'approved'}});
  const {getGuestRoster}=load('src/lib/guest-roster.ts');const {getPostNotificationStatus,postNotificationSummaries}=load('src/lib/post-notification-status.ts');
  const roster=await getGuestRoster(wedding.id,owner.id);
  assert.equal(roster.guests.length,11);assert.equal(roster.pendingCount,1);assert.equal(roster.guests.some(g=>g.id===duplicate.id),false);assert.equal(roster.guests.some(g=>g.id===guests[1].g.id && g.rsvpStatus==='no'),true);assert.equal(roster.guests.some(g=>g.name===co.name),false);
  assert.equal(roster.guests.find(g=>g.id===legacy.id).organizerName,'Added earlier');assert.equal(roster.guests.find(g=>g.id===guests[0].g.id).organizerName,'Co-admin');assert.equal(roster.guests.find(g=>g.id===legacy.id).canReview,false);
  assert.equal((await getGuestRoster(wedding.id,co.id)).guests.length,11);
  await assert.rejects(()=>getGuestRoster(wedding.id,outsider.id));await assert.rejects(()=>getGuestRoster(wedding.id,guests[2].u.id));
  const details=await getPostNotificationStatus(wedding.id,post.id,owner.id);assert.equal(details.summary.total,10,'Legacy announcement records appear alongside post records');assert.equal(details.summary.counts.delivered,2);assert.equal(details.recipients[0].lastFour,guests[0].u.whatsappPhone.slice(-4));
  assert.equal(JSON.stringify(details).includes(guests[0].u.whatsappPhone),false,'Details mask recipient numbers');assert.equal('messageId' in details.recipients[0],false);assert.equal('attemptToken' in details.recipients[0],false);
  await assert.rejects(()=>getPostNotificationStatus(wedding.id,post.id,guests[2].u.id));await assert.rejects(()=>getPostNotificationStatus(event2.id,post.id,outsider.id));
  await getPostNotificationStatus(wedding.id,post.id,co.id);
  const foreign=await p.guest.create({data:{weddingId:event2.id,name:'Foreign guest'}});
  const bad=await p.whatsAppUpdateNotification.create({data:{guestId:foreign.id,postId:post.id,recipient:'+919999999999',consentAt:new Date(),status:'failed'}});
  assert.equal((await postNotificationSummaries(wedding.id,[post]))[post.id].total,10,'Cross-event recipient rows cannot leak');
  await assert.rejects(()=>getPostNotificationStatus(wedding.id,post.id,owner.id,bad.id));
  // Cursor pagination must not hide recipients when a post has more than 50.
  const bulk=await p.socialPost.create({data:{weddingId:wedding.id,authorUserId:owner.id,content:'Bulk history'}});
  for(let i=0;i<55;i++){const g=await p.guest.create({data:{weddingId:wedding.id,name:`Historic ${i}`}});await p.whatsAppUpdateNotification.create({data:{guestId:g.id,postId:bulk.id,recipient:'+919876543200',consentAt:new Date(),status:'delivered'}});}
  const first=await getPostNotificationStatus(wedding.id,bulk.id,owner.id),second=await getPostNotificationStatus(wedding.id,bulk.id,owner.id,first.nextCursor);assert.equal(first.summary.total,55);assert.equal(first.recipients.length,50);assert.equal(second.recipients.length,5);assert.equal(new Set([...first.recipients,...second.recipients].map(r=>r.id)).size,55);
  const rosterRoute=load('src/app/api/weddings/[id]/roster/route.ts'),statusRoute=load('src/app/api/weddings/[id]/posts/[postId]/notifications/route.ts');
  const req=new NextRequest(`https://memorica.example/api/weddings/${wedding.id}/roster`);
  assert.equal((await rosterRoute.GET(req,{params:{id:wedding.id}})).status,401);currentUser=guests[2].u;assert.equal((await rosterRoute.GET(req,{params:{id:wedding.id}})).status,403);assert.equal((await statusRoute.GET(req,{params:{id:wedding.id,postId:post.id}})).status,403);currentUser=owner;
  const response=await statusRoute.GET(req,{params:{id:wedding.id,postId:post.id}});assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  // Feed summaries are organizer-only, even when a guest can view the feed.
  const {getSocialHubData}=load('src/lib/social.ts');const hostHub=await getSocialHubData(wedding.id,owner.id),guestHub=await getSocialHubData(wedding.id,guests[2].u.id);
  assert.equal(hostHub.posts.find(x=>x.id===post.id).notificationDelivery.total,10);assert.equal(guestHub.posts.some(x=>'notificationDelivery' in x),false);
  await p.eventMembership.update({where:{weddingId_userId:{weddingId:wedding.id,userId:co.id}},data:{membershipStatus:'revoked'}});await assert.rejects(()=>getGuestRoster(wedding.id,co.id));await assert.rejects(()=>getPostNotificationStatus(wedding.id,post.id,co.id));
  assert.equal((await p.guest.findUniqueOrThrow({where:{id:guests[0].g.id}})).accessStatus,'pending','Reading status never approves guests');
  console.log('PASS: honest delivery counts, legacy history, organizer/co-admin authorization and revocation, private feed summaries, masked/paginated details, cross-event guards, canonical guest roster, historical contacts, organizer attribution and read-only behavior. No messages sent.');
}finally{await p.$disconnect();await db.cleanup();}})().catch(e=>{console.error(e);process.exitCode=1;});
