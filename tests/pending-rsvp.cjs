const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {NextRequest}=require("next/server");
const {testDatabase}=require("./helpers/database.cjs");
const database=testDatabase("pendingrsvp");
const cache=new Map();let cookieRaw=null;
function load(file){
  const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;
  const mod={exports:{}};cache.set(name,mod);
  const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(id=>{
    if(id==="next/headers")return {cookies:()=>({get:key=>key==="wm_prod_session"&&cookieRaw?{value:cookieRaw}:undefined})};
    if(id.startsWith("@/"))return load(path.resolve("src",id.slice(2)+".ts"));
    if(id.startsWith("."))return load(path.resolve(path.dirname(name),id+".ts"));
    return require(id);
  },mod,mod.exports);return mod.exports;
}
(async()=>{
 database.setup();const {prisma}=load("src/lib/prisma.ts");
 try {
  const {createWedding}=load("src/lib/db.ts");
  const {normalizeEventSetup}=load("src/lib/event-setup.ts");
  const {createDatabaseSession}=load("src/lib/auth.ts");
  const {pendingRsvpEvents,rsvpPromptKey}=load("src/lib/pending-rsvp.ts");
  const auth=load("src/lib/routes/auth/session/route.ts");
  const invitation=load("src/lib/routes/invite/[slug]/route.ts");
  const owner=await prisma.user.create({data:{name:"Test Owner",email:"pending-owner@example.com",googleSub:"pending-owner"}});
  const guest=await prisma.user.create({data:{name:"Test Guest",email:"pending-guest@example.com",googleSub:"pending-guest",whatsappPhone:"+919876543210"}});
  const session=await createDatabaseSession(guest.id);cookieRaw=session.rawToken;
  const complete=normalizeEventSetup({groomName:"Test Groom",brideName:"Test Bride",card:{id:"pendingcard123",name:"card.pdf",mime:"application/pdf"}});
  const events=[];
  for(const [index,status] of ["pending","pending","yes","no","maybe","pending","pending","pending"].entries()){
   const event=await createWedding({ownerUserId:index===6?guest.id:owner.id,eventType:"Wedding",eventTitle:"Test invitation "+index,date:"2027-02-14",endDate:"2027-02-15",venue:"Test venue"});
   if(index!==5)await prisma.wedding.update({where:{id:event.id},data:{setupDetails:JSON.stringify(complete)}});
   await prisma.guest.create({data:{weddingId:event.id,name:guest.name,email:index===0?guest.email:null,phone:"+919876543210",linkedUserId:index===0?null:guest.id,inviteToken:"pending-test-"+index,rsvpStatus:status}});
   if(index===7)await prisma.eventMembership.create({data:{weddingId:event.id,userId:guest.id,role:"co_admin",membershipStatus:"active"}});
   events.push(event);
  }
  let response=await auth.GET(new NextRequest("https://example.test/api/auth/session"));assert.equal(response.status,200);let data=await response.json();
  assert(data.signInSession,"Sign-in has a stable, non-credential prompt scope");assert(!JSON.stringify(data).includes(session.rawToken),"Never return session credentials to the client");
  assert.equal(data.invitedWeddings.length,6,"Managed events remain outside the guest RSVP queue");
  let pending=pendingRsvpEvents(data.invitedWeddings);
  assert.equal(pending.length,2,"Prompt only ready pending invitations; Yes, No and Maybe count as completed");
  for (const index of [2,3,4]) {
   const requested=pendingRsvpEvents(data.invitedWeddings,events[index].slug,true);
   assert.equal(requested[0].id,events[index].id,"A deliberate RSVP return reviews the requested event even when it already has an answer");
   assert.equal(requested.length,3,"Only the explicitly requested answered event joins the pending queue");
  }
  assert.equal(pendingRsvpEvents(data.invitedWeddings,events[5].slug,true).length,2,"An explicit return cannot enable RSVP for an incomplete event");
  assert(!pendingRsvpEvents(data.invitedWeddings,events[6].slug,true).some(event=>event.id===events[6].id),"An organizer's managed event is never put in the guest RSVP flow");

  assert.equal((await prisma.guest.findFirst({where:{weddingId:events[0].id}})).linkedUserId,guest.id,"Verified Google email identifies an invitation even when signing in from the dashboard");
  assert.equal(pendingRsvpEvents([...pending,pending[0]]).length,2,"Duplicate rows do not create duplicate questions");
  assert.equal(pendingRsvpEvents(data.invitedWeddings,events[1].slug)[0].id,events[1].id,"The invitation just opened takes priority");
  const firstKey=rsvpPromptKey(guest.id,data.signInSession);
  const again=await (await auth.GET(new NextRequest("https://example.test/api/auth/session"))).json();assert.equal(rsvpPromptKey(guest.id,again.signInSession),firstKey,"Profile/session refresh is not a new sign-in prompt");
  for(const [event,status] of [[events[0],"no"],[events[1],"maybe"]]){
   response=await invitation.POST(new NextRequest("https://memorica.example/api/invite/"+event.slug,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rsvpStatus:status})}),{params:{slug:event.slug}});
   assert.equal(response.status,200);
  }
  data=await (await auth.GET(new NextRequest("https://example.test/api/auth/session"))).json();assert.equal(pendingRsvpEvents(data.invitedWeddings).length,0,"Once all invitations are answered there is no automatic RSVP popup");
  assert.equal(pendingRsvpEvents(data.invitedWeddings,events[0].slug,true).length,1,"Even with no pending invitations, the explicit post-sign-in response must be confirmed");
  response=await invitation.POST(new NextRequest("https://memorica.example/api/invite/"+events[0].slug,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rsvpStatus:"yes",arrivalLater:true})}),{params:{slug:events[0].slug}});
  assert.equal(response.status,200,"Previously answered RSVP can still be changed from the event");
  data=await (await auth.GET(new NextRequest("https://example.test/api/auth/session"))).json();assert.equal(pendingRsvpEvents(data.invitedWeddings).length,0);
  assert.equal(data.invitedWeddings.find(event=>event.id===events[0].id).canAccessSocial,false,"A new Yes must still wait for host approval");
  const nextSession=await createDatabaseSession(guest.id);cookieRaw=nextSession.rawToken;
  data=await (await auth.GET(new NextRequest("https://example.test/api/auth/session"))).json();assert.notEqual(rsvpPromptKey(guest.id,data.signInSession),firstKey,"A new sign-in has its own dismissal scope");
  cookieRaw=null;assert.equal((await (await auth.GET(new NextRequest("https://example.test/api/auth/session"))).json()).user,null);
  console.log("PASS: sign-in from anywhere identifies linked/verified-email invitations; multiple pending events, completed No/Maybe/Yes, ready-event filtering, organizer exclusions, stable login scopes, manual RSVP changes and credential privacy. No messages sent.");
 }finally{await prisma.$disconnect();await database.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
