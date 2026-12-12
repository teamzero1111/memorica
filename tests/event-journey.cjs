const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
  return mod.exports;
}
const { normalizeEventSetup, parseEventSetup, missingEventDetails, invitationOptions, AVAILABLE_EVENT_TYPES, EVENT_TYPES } = load('src/lib/event-setup.ts');
const { guestInvitationStage } = load('src/lib/guest-invitation-stage.ts');
const { isVisibleHostTab } = load('src/lib/event-navigation.ts');
const card = { id: 'overall123', name: 'Overall.pdf', mime: 'application/pdf' };
const ownCard = { id: 'ceremony123', name: 'Mehndi.png', mime: 'image/png' };
const ceremony = { id: 'mehndi', name: 'Mehndi', from: '2026-12-10T10:00', to: '2026-12-10T12:00', remarks: '', card: null };
const base = { eventType: 'Wedding', coupleNames: '', date: '2026-12-10', endDate: '2026-12-12', venue: 'Jaipur', description: null };
function setup(extra = {}) { return normalizeEventSetup({ groomName: 'Mohit', brideName: 'Reena', card, ...extra }); }
assert.deepEqual(AVAILABLE_EVENT_TYPES, ['Wedding']);
assert(EVENT_TYPES.includes('Birthday'), 'Preserve existing event types for stored records');
assert.deepEqual(missingEventDetails({ ...base, setup: setup() }), [], 'Neither a message nor ceremonies nor photos are required');
const coverPhoto={id:'photocover123',name:'cover.jpg',mime:'image/jpeg'};
const photoSetup=setup({invitationDesign:'photo-envelope',card:null,photos:[coverPhoto],subEvents:[{...ceremony,useOverallInvitation:true}]});
assert.deepEqual(missingEventDetails({...base,setup:photoSetup}),[],'A photo invitation replaces the mandatory uploaded overall card');
assert.deepEqual(invitationOptions({eventTitle:'Photo wedding',setup:photoSetup}).map(o=>[o.key,o.card.id]),[['overall','photocover123'],['mehndi','photocover123']]);
assert.deepEqual(missingEventDetails({...base,setup:setup({invitationDesign:'photo-envelope',card,photos:[]})}),['Invitation cover photo'],'Photo mode requires its own cover and cannot silently use an old uploaded card');
assert(missingEventDetails({...base,setup:setup({invitationDesign:'photo-envelope',card:null,photos:[card]})}).includes('Invitation photos must be images'));
assert.throws(()=>setup({invitationDesign:'unknown'}),/supported invitation design/);
assert.throws(()=>setup({photoFit:'javascript'}),/photo framing/);
assert.deepEqual(missingEventDetails({ ...base, setup: setup({ invitationMode: 'specific', card: null, subEvents: [{ ...ceremony, card: ownCard }] }) }), ['Overall invitation card']);
const mixed = setup({ invitationMode: 'universal', subEvents: [
  { ...ceremony, useOverallInvitation: true, card: ownCard },
  { ...ceremony, id: 'haldi', name: 'Haldi', useOverallInvitation: false, card: ownCard },
] });
assert.deepEqual(missingEventDetails({ ...base, setup: mixed }), []);
const choices = invitationOptions({ eventTitle: 'Mohit Weds Reena', setup: mixed });
assert.deepEqual(choices.map(choice => choice.key), ['overall', 'mehndi', 'haldi']);
assert.deepEqual(choices.map(choice => choice.card.id), ['overall123', 'overall123', 'ceremony123']);
assert.deepEqual(invitationOptions({ eventTitle: 'Mohit Weds Reena', setup: parseEventSetup(JSON.stringify(mixed)) }), choices, 'Per-ceremony choices survive saving');
assert.equal(mixed.subEvents[0].card.id, ownCard.id, 'Temporarily reusing the overall card preserves a previous ceremony upload');
assert.deepEqual(missingEventDetails({ ...base, setup: setup({ subEvents: [{ ...ceremony, useOverallInvitation: false }] }) }), ['Invitation card: Mehndi']);
assert.equal(invitationOptions({ eventTitle: 'Wedding', setup: setup({ invitationMode: 'universal', subEvents: [ceremony] }) })[1].card.id, card.id, 'Legacy universal events still inherit');
assert.equal(invitationOptions({ eventTitle: 'Wedding', setup: setup({ invitationMode: 'specific', subEvents: [{ ...ceremony, card: ownCard }] }) })[1].card.id, ownCard.id, 'Legacy specific cards remain selected');
assert.throws(() => setup({ subEvents: [{ ...ceremony, useOverallInvitation: 'yes' }] }), /overall invitation/);
assert(missingEventDetails({ ...base, setup: setup({ subEvents: [{ ...ceremony, from: '' }] }) }).some(item => item.startsWith('Sub-event')));
assert(missingEventDetails({ ...base, setup: setup({ subEvents: [{ ...ceremony, to: '2026-12-13T12:00' }] }) }).some(item => item.includes('within')));
assert(missingEventDetails({ ...base, setup: setup({ groomName: '' }) }).includes('Groom’s name'));
for (const status of ['not_shared', 'link_shared', 'opened', 'responded']) {
  assert.equal(guestInvitationStage({ invitationStatus: status, rsvpStatus: 'pending' }), status === 'not_shared' ? 'remaining' : 'pending');
  for (const response of ['yes', 'no', 'maybe']) assert.equal(guestInvitationStage({ invitationStatus: status, rsvpStatus: response }), response);
}
for (const tab of ['setup', 'guests', 'share', 'team', 'overview', 'analytics']) assert(isVisibleHostTab(tab));
for (const tab of ['social', 'family', 'budget', 'bookings', 'updates']) assert(!isVisibleHostTab(tab));
console.log('PASS: required overall card, optional invitation message/breakup, inherited and specific ceremony cards, legacy compatibility, guest RSVP stages, simplified navigation. No messages sent.');
