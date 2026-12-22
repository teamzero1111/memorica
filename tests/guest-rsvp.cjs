const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {NextRequest}=require("next/server");
const {testDatabase}=require("./helpers/database.cjs");
const database=testDatabase("guestrsvp");
const cache=new Map();let currentUser=null;
function load(file){
  const name=path.resolve(file);if(cache.has(name))return cache.get(name).exports;
  const mod={exports:{}};cache.set(name,mod);
  const code=ts.transpileModule(fs.readFileSync(name,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(id=>{
    if(id==="@/lib/auth")return {getAuthenticatedUserFromCookies:async()=>currentUser};
    if(id.startsWith("@/"))return load(path.resolve("src",id.slice(2)+".ts"));
    if(id.startsWith("."))return load(path.resolve(path.dirname(name),id+".ts"));
    return require(id);
  },mod,mod.exports);return mod.exports;
}
(async()=>{
  database.setup(); const {prisma}=load("src/lib/prisma.ts");
  try {
    const {createWedding, saveUserWhatsAppNumber, getWeddingAccess}=load("src/lib/db.ts");
    const {normalizeEventSetup}=load("src/lib/event-setup.ts");
    const route=load("src/lib/routes/invite/[slug]/route.ts");
    const owner=await prisma.user.create({data:{name:"Test Host",email:"rsvp-host@example.com",googleSub:"rsvp-host"}});
    const user=await prisma.user.create({data:{name:"Guest One",email:"rsvp-guest@example.com",googleSub:"rsvp-guest"}});
    const other=await prisma.user.create({data:{name:"Other Guest",email:"rsvp-other@example.com",googleSub:"rsvp-other"}});
    const event=await createWedding({ownerUserId:owner.id,eventType:"Wedding",eventTitle:"Compact RSVP test",date:"2027-02-14",endDate:"2027-02-15",venue:"Test venue"});
    await prisma.wedding.update({where:{id:event.id},data:{setupDetails:JSON.stringify(normalizeEventSetup({groomName:"Test Groom",brideName:"Test Bride",card:{id:"testcard123",name:"card.pdf",mime:"application/pdf"}}))}});
    const unrelated=await prisma.guest.create({data:{weddingId:event.id,name:"Unrelated person",phone:"+919876543210",inviteToken:"unrelated-token"}});
    const post=body=>route.POST(new NextRequest("https://memorica.example/api/invite/"+event.slug,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),{params:{slug:event.slug}});
    assert.equal((await post({rsvpStatus:"yes",name:"Fake",phone:"+919876543210"})).status,401);
    assert.equal(await prisma.guest.count({where:{weddingId:event.id}}),1,"Anonymous requests must not write RSVPs");
    currentUser=user;
    assert.equal((await post({rsvpStatus:"yes"})).status,422,"A communication number is required");
    await saveUserWhatsAppNumber(user.id,"+919876543210",{name:"Confirmed Guest",optIn:false});
    currentUser = await prisma.user.findUnique({ where: { id: user.id } });
    assert.equal(currentUser.whatsappConsentAt,null,"Saving contact details must not silently opt in");
    assert.equal((await prisma.guest.findUnique({where:{id:unrelated.id}})).linkedUserId,null,"Self-declared numbers must never claim another invitation");
    assert.equal((await getWeddingAccess(event.id,user.id)).canViewUpdates,false);
    const simpleYes = await post({ rsvpStatus: "yes" });
    assert.equal(simpleYes.status, 200, "A Yes RSVP can be saved without an arrival date");
    assert.equal((await simpleYes.json()).guest.plannedArrival, null);
    assert.equal((await post({rsvpStatus:"yes",plannedArrival:"2027-02-30",plannedDeparture:"2027-03-01"})).status,400);
    assert.equal((await post({rsvpStatus:"yes",arrivalLater:true})).status,200,"Arrival can explicitly be confirmed later");
    assert.equal((await post({rsvpStatus:"garbage"})).status,400);
    for (const plannedArrival of ["2027-02-04", "2027-02-16"]) {
      const outside = await post({ rsvpStatus: "yes", plannedArrival });
      assert.equal(outside.status, 400);
      assert.equal((await outside.json()).code, "arrival_out_of_range");
    }
    const yes=await post({rsvpStatus:"yes",name:"Forged name",email:other.email,phone:"+919999999999",partySize:20,plannedArrival:"2027-02-14",plannedDeparture:"2027-02-16",sharePlannedDates:true});
    assert.equal(yes.status,200); const response=(await yes.json()).guest;
    assert.equal(response.name,"Confirmed Guest"); assert.equal(response.email,user.email); assert.equal(response.phone,"+919876543210");
    assert.equal(response.partySize,1,"Guest-count input is ignored"); assert.equal(response.plannedArrival.slice(0,10),"2027-02-14"); assert.equal(response.plannedDeparture,null,"Departure input is ignored");
    assert.notEqual(response.id,unrelated.id,"No phone matching at the RSVP boundary");
    assert.equal((await prisma.guest.findUnique({where:{id:unrelated.id}})).rsvpStatus,"pending");
    assert.equal((await getWeddingAccess(event.id,user.id)).canViewUpdates,false,"A new Yes waits for host approval");
    const consentFromInvite = async () => {
      const result = await route.GET(new NextRequest("https://memorica.example/api/invite/" + event.slug), { params: { slug: event.slug } });
      assert.equal(result.status, 200);
      return (await result.json()).personalizedGuest.whatsappConsentNumber;
    };
    assert.equal(await consentFromInvite(), null, "Submitting RSVP without a WhatsApp choice does not grant consent");
    const staleNumber = await post({ rsvpStatus: "yes", arrivalLater: true, whatsappOptIn: true, whatsappOptInPhone: "+919000000000" });
    assert.equal(staleNumber.status, 409, "A draft cannot opt in a different number");
    assert.equal((await post({ rsvpStatus: "yes", whatsappOptIn: true, whatsappOptInPhone: currentUser.whatsappPhone })).status, 200);
    assert.equal(await consentFromInvite(), currentUser.whatsappPhone, "Matching event consent is returned to its owner");
    const originalConsent = await prisma.guest.findUniqueOrThrow({ where: { id: response.id } });
    const simpleRepeat = await post({ rsvpStatus: "yes", whatsappOptIn: true, whatsappOptInPhone: currentUser.whatsappPhone });
    assert.equal(simpleRepeat.status, 200);
    assert.equal((await simpleRepeat.json()).guest.plannedArrival.slice(0, 10), "2027-02-14", "The simplified RSVP preserves an existing arrival date");
    const repeated = await prisma.guest.findUniqueOrThrow({ where: { id: response.id } });
    assert.deepEqual(repeated.whatsappConsentAt, originalConsent.whatsappConsentAt, "Repeated consent for the same number preserves queued notification eligibility");
    await prisma.guest.update({ where: { id: response.id }, data: { whatsappConsentPhone: "+919000000000" } });
    assert.equal(await consentFromInvite(), null, "Consent for a different number is never preselected");
    assert.equal((await post({ rsvpStatus: "yes", arrivalLater: true, whatsappOptIn: false, whatsappOptInPhone: currentUser.whatsappPhone })).status, 200);
    const optedOut = await prisma.guest.findUniqueOrThrow({ where: { id: response.id } });
    assert.equal(optedOut.whatsappConsentAt, null);
    assert.equal(await consentFromInvite(), null);
    await load("src/lib/guest-approvals.ts").reviewGuestApprovals({eventId:event.id,actorId:owner.id,guestIds:[response.id],decision:"approve"});
    assert.equal((await getWeddingAccess(event.id,user.id)).canViewUpdates,true);
    await prisma.guest.update({where:{id:response.id},data:{partySize:4,rsvpNote:"Keep historical notes"}});
    const maybe=await post({rsvpStatus:"maybe",plannedArrival:"2027-02-14",plannedDeparture:"2027-02-15"});
    const maybeGuest=(await maybe.json()).guest; assert.equal(maybeGuest.plannedArrival,null); assert.equal(maybeGuest.plannedDeparture,null); assert.equal(maybeGuest.partySize,4); assert.equal(maybeGuest.rsvpNote,"Keep historical notes");
    assert.equal((await getWeddingAccess(event.id,user.id)).canViewUpdates,false,"Maybe must not unlock updates");
    assert.equal((await post({rsvpStatus:"no"})).status,200);
    assert.equal((await getWeddingAccess(event.id,user.id)).canAccessSocial,false,"No must revoke feed access");
    assert.equal(await prisma.guest.count({where:{weddingId:event.id,linkedUserId:user.id}}),1,"Updates should reuse the account’s own RSVP");
    await saveUserWhatsAppNumber(other.id,"+919876543210",{optIn:true});
    currentUser=await prisma.user.findUnique({where:{id:other.id}});
    const denied=await post({rsvpStatus:"no",inviteToken:response.inviteToken});
    assert.equal(denied.status,409,"A different verified Google account cannot edit a claimed invitation");
    assert.equal((await prisma.guest.findUnique({where:{id:response.id}})).linkedUserId,user.id);
    console.log("PASS: anonymous RSVP blocked; Google identity and mandatory contact enforced; self-declared phone cannot claim guests; consent explicit; simple Yes accepts no date and preserves saved dates; legacy dates validated; No/Maybe dates cleared; forged contact/count ignored; history and single-owner claims preserved. No messages sent.");
  } finally { await prisma.$disconnect(); await database.cleanup(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
