const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {NextRequest}=require("next/server");
const {testDatabase}=require("./helpers/database.cjs");
const database=testDatabase("photoinvite");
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
  database.setup();const {prisma}=load("src/lib/prisma.ts");
  try{
    const {createWedding,updateWedding}=load("src/lib/db.ts");
    const {missingEventDetails,invitationOptions}=load("src/lib/event-setup.ts");
    const publicRoute=load("src/lib/routes/invite/[slug]/route.ts");
    const media=load("src/lib/routes/media/route.ts");
    const owner=await prisma.user.create({data:{name:"Test Host",email:"photo-host@example.com",googleSub:"synthetic-photo-host",onboardingCompleted:true}});
    const other=await prisma.user.create({data:{name:"Other Host",email:"other-photo@example.com",googleSub:"synthetic-other",onboardingCompleted:true}});
    const event=await createWedding({ownerUserId:owner.id,eventType:"Wedding",eventTitle:"Photo wedding test",date:"2027-02-14",endDate:"2027-02-15",venue:"Synthetic venue"});
    const otherEvent=await createWedding({ownerUserId:other.id,eventType:"Wedding",eventTitle:"Other test",date:"2027-02-14",endDate:"2027-02-15",venue:"Other venue"});
    const asset=await prisma.eventAsset.create({data:{weddingId:event.id,name:"cover.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217])}});
    const foreign=await prisma.eventAsset.create({data:{weddingId:otherEvent.id,name:"foreign.jpg",mime:"image/jpeg",data:Buffer.from([255,216,255,217])}});
    const pdf=await prisma.eventAsset.create({data:{weddingId:event.id,name:"legacy.pdf",mime:"application/pdf",data:Buffer.from("%PDF-1.7\n%%EOF")}});
    const photo={id:asset.id,name:"spoofed-name",mime:"application/pdf"};
    const updated=await updateWedding(event.id,owner.id,{setup:{invitationDesign:"photo-envelope",photoFit:"contain",groomName:"Anukant",brideName:"Payal",photos:[photo],card:null}});
    assert.equal(updated.setup.photos[0].name,"cover.jpg");assert.equal(updated.setup.photos[0].mime,"image/jpeg","Server must use stored asset metadata");
    assert.equal(updated.setup.invitationDesign,"photo-envelope");assert.equal(updated.setup.photoFit,"contain");
    assert.deepEqual(missingEventDetails(updated),[]);assert.equal(invitationOptions(updated)[0].card.id,asset.id);
    const response=await publicRoute.GET(new NextRequest(`https://memorica.example/api/invite/${event.slug}?invitation=overall`),{params:{slug:event.slug}});
    assert.equal(response.status,200);const publicData=await response.json();assert.equal(publicData.viewerAccess.isAuthenticated,false);assert.equal(publicData.viewerAccess.canViewUpdates,false);assert.equal(publicData.wedding.selectedCard.id,asset.id);
    assert.equal((await media.read(asset.id)).status,200,"Saved complete photo invitation is public without sign-in");
    assert.equal((await media.read(foreign.id)).status,404,"Other drafts must remain private");
    await assert.rejects(updateWedding(event.id,other.id,{setup:updated.setup}),/Forbidden/);
    await assert.rejects(updateWedding(event.id,owner.id,{setup:{...updated.setup,photos:[{id:foreign.id,name:"bad.jpg",mime:"image/jpeg"}]}}),/Upload media to this event/);
    await assert.rejects(updateWedding(event.id,owner.id,{setup:{...updated.setup,photos:[{id:pdf.id,name:"fake.jpg",mime:"image/jpeg"}]}}),/photos must be images/);
    const restored=await updateWedding(event.id,owner.id,{setup:{...updated.setup,invitationDesign:"uploaded",card:{id:pdf.id,name:pdf.name,mime:pdf.mime}}});
    assert.equal(invitationOptions(restored)[0].card.id,pdf.id,"Switching back preserves the existing uploaded-card journey");
    assert.equal(restored.setup.photos[0].id,asset.id,"Switching designs does not destroy photos");
    console.log("PASS: photo-only invitations persist without a PDF, stored image metadata validated, anonymous viewing works, drafts and other-event assets stay protected, unauthorized edits rejected, existing cards preserved. No messages sent.");
  }finally{await prisma.$disconnect();await database.cleanup();}
})().catch(error=>{console.error(error);process.exitCode=1;});
