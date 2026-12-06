const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
let transportOptions, sentMessage, closes = 0, failure = false, accepted = true;
const fakeNodemailer = { createTransport(options) { transportOptions = options; return {
  async sendMail(message) { sentMessage = message; if (failure) throw new Error('PRIVATE_GMAIL_PASSWORD_AND_PROVIDER_RESPONSE'); return { messageId: 'mock-gmail-id', accepted: accepted ? message.to : [] }; },
  close() { closes++; },
}; } };
function load(file) {
  file = path.resolve(file); if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} }; cache.set(file, mod);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name === 'nodemailer' ? fakeNodemailer : name.startsWith('.') ? load(path.resolve(path.dirname(file), name + '.ts')) : require(name), mod, mod.exports);
  return mod.exports;
}
(async () => {
  const { coAdminEmailConfiguration, sendCoAdminEmail } = load('src/lib/co-admin-email.ts');
  Object.assign(process.env, { EMAIL_PROVIDER: 'gmail', GMAIL_USER: 'test-sender@gmail.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop', EMAIL_FROM: 'Unexpected <other@example.com>', MEMORICA_PUBLIC_URL: 'https://memorica.example.com' });
  assert(coAdminEmailConfiguration().ready);
  assert.equal(coAdminEmailConfiguration().from, 'Memorica <test-sender@gmail.com>');
  const message = { email: 'recipient@example.com', name: '<Family>', inviterName: 'Event Owner', eventTitle: '<Wedding>', acceptanceUrl: 'https://memorica.example.com/co-admin/accept#token=' + 'A'.repeat(43), attemptId: 'test-attempt' };
  assert.equal(await sendCoAdminEmail(message), 'mock-gmail-id');
  assert.equal(transportOptions.host, 'smtp.gmail.com'); assert.equal(transportOptions.port, 465); assert.equal(transportOptions.secure, true);
  assert.equal(transportOptions.auth.user, 'test-sender@gmail.com'); assert.equal(transportOptions.auth.pass, 'abcdefghijklmnop');
  assert.equal(transportOptions.tls.minVersion, 'TLSv1.2'); assert.equal(transportOptions.logger, false); assert.equal(transportOptions.debug, false);
  assert.equal(transportOptions.disableFileAccess, true); assert.equal(transportOptions.disableUrlAccess, true);
  assert.equal(sentMessage.from, 'Memorica <test-sender@gmail.com>'); assert.deepEqual(sentMessage.to, ['recipient@example.com']);
  assert(sentMessage.html.includes('&lt;Wedding&gt;')); assert(sentMessage.html.includes('&lt;Family&gt;')); assert(sentMessage.text.includes('#token='));
  assert(closes > 0);
  failure = true;
  await assert.rejects(sendCoAdminEmail(message), error => !error.message.includes('PRIVATE') && /could not be confirmed/.test(error.message));
  failure = false; accepted = false;
  await assert.rejects(sendCoAdminEmail(message), /could not be confirmed/);
  process.env.GMAIL_APP_PASSWORD = ''; assert.equal(coAdminEmailConfiguration().ready, false);
  await assert.rejects(sendCoAdminEmail(message), /not been configured/);
  process.env.GMAIL_APP_PASSWORD = 'abcdefghijklmnop'; process.env.EMAIL_PROVIDER = 'unknown'; assert.equal(coAdminEmailConfiguration().ready, false);
  process.env.EMAIL_PROVIDER = 'gmail'; process.env.MEMORICA_PUBLIC_URL = 'http://public.example.com'; assert.equal(coAdminEmailConfiguration().ready, false);
  console.log('PASS: Gmail sender selection, App Password normalization, encrypted SMTP, recipient acceptance, private-error redaction, connection cleanup, configuration gating and escaped invitation email. No real email sent.');
})().catch(error => { console.error(error); process.exitCode = 1; });
