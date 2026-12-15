const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
function load(file, mocks = {}) {
  const mod = { exports:{} };
  const code = ts.transpileModule(fs.readFileSync(file,"utf8"), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  new Function("require","module","exports",code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load(path.resolve("src",name.slice(2)+".ts"),mocks);
    if (name.startsWith(".")) return load(path.resolve(path.dirname(file),name+".ts"),mocks);
    return require(name);
  },mod,mod.exports);
  return mod.exports;
}
const {normalizeInvitationPreview} = load("src/lib/invitation-preview.ts");
const {invitationOptions} = load("src/lib/event-setup.ts");
const cover = {id:"cover123",name:"cover.jpg",mime:"image/jpeg"};
const second = {id:"second123",name:"second.jpg",mime:"image/jpeg"};
const ceremony = {id:"ceremony123",name:"haldi.jpg",mime:"image/jpeg"};
const event = {
  eventTitle:"A wedding preview",eventType:"Wedding",date:"2027-02-14",endDate:"2027-02-15",venue:"Test venue",
  setup:{invitationDesign:"photo-envelope",groomName:"Test Groom",brideName:"Test Bride",photos:[cover,second],subEvents:[
    {id:"haldi",name:"Haldi",from:"2027-02-14T10:00",to:"2027-02-14T12:00",remarks:"Wear yellow",useOverallInvitation:false,card:ceremony},
    {id:"reception",name:"Reception",from:"2027-02-15T18:00",to:"2027-02-15T21:00",remarks:"",useOverallInvitation:true,card:null},
  ]},
};
const overall = normalizeInvitationPreview({...event,ownerEmail:"private@example.com",inviteToken:"must-not-leak",guests:[{phone:"must-not-leak"}]});
assert.equal(overall.selectedInvitationKey,"overall");
assert.equal(overall.setup.photos.length,2);
assert(!JSON.stringify(overall).includes("must-not-leak"));
assert(!JSON.stringify(overall).includes("private@example.com"));
for (const [key,expected] of [["overall",cover],["haldi",ceremony],["reception",cover]]) {
  const model = normalizeInvitationPreview({...event,selectedInvitationKey:key});
  assert.equal(model.selectedInvitationKey,key);
  assert.equal(invitationOptions(model).find(option => option.key===key).card.id,expected.id);
}
assert.throws(()=>normalizeInvitationPreview({...event,selectedInvitationKey:"nonexistent"}),/unavailable/);
assert.throws(()=>normalizeInvitationPreview({...event,selectedInvitationKey:{}}),/Invalid/);
assert.equal(normalizeInvitationPreview({...event,setup:{groomName:"A",brideName:"B"}}).setup.photos.length,0,"Draft previews can show a photo placeholder");
const pdf = {id:"pdf123",name:"invitation.pdf",mime:"application/pdf"};
const uploaded = normalizeInvitationPreview({...event,setup:{...event.setup,invitationDesign:"uploaded",card:pdf}});
assert.equal(invitationOptions(uploaded)[0].card.id,pdf.id);
const video = {id:"video123",name:"invitation.mp4",mime:"video/mp4"};
const videoPreview = normalizeInvitationPreview({...event,setup:{...event.setup,invitationDesign:"uploaded",card:video}});
assert.equal(invitationOptions(videoPreview)[0].card.mime,"video/mp4");
assert.equal(invitationOptions(videoPreview).find(option=>option.key==="reception").card.id,video.id,"An inherited ceremony keeps the video");
let previewProps;
const SendPreview = load("src/components/invitations/InvitationSendPreview.tsx",{
  "@/components/EventSetupForm":{MediaPreview:()=>React.createElement("span",null,"Uploaded invitation")},
  "./InvitationPreview":{__esModule:true,default:props=>{previewProps=props;return React.createElement("button",{type:"button"},"Preview full invitation");}},
}).default;
const html = renderToStaticMarkup(React.createElement(SendPreview,{wedding:{...overall,id:"test-event",slug:"test"},invitationKey:"haldi"}));
assert.match(html,/3 photos/);
assert.match(html,/Cover photo only/);
assert.match(html,/personal link/);
assert.equal(previewProps.event.selectedInvitationKey,"haldi");
assert.equal(previewProps.event.setup.photos.length,2);
assert.equal(previewProps.event.setup.subEvents[0].card.id,ceremony.id);
assert(!("guests" in previewProps.event));
console.log("PASS: full photo/gallery data, selected and inherited ceremony cards, uploaded PDF, draft placeholders, safe preview fields and send-screen preview wiring. No network or sends.");
