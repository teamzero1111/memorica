// Read private local configuration and verify authentication without sending mail.
const { loadEnvConfig } = require("@next/env");
const nodemailer = require("nodemailer");
loadEnvConfig(process.cwd());
(async () => {
  const user = process.env.GMAIL_USER?.trim() || "";
  const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
  if (!user || !/^[A-Za-z0-9]{16}$/.test(pass)) throw new Error("Save the Gmail sender and its 16-character App Password in private local settings first.");
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, logger: false, debug: false });
  let timer;
  try {
    await Promise.race([transport.verify(), new Promise((_, reject) => { timer = setTimeout(() => { transport.close(); reject(new Error("timeout")); }, 20000); })]);
    console.log("Gmail accepted the secure connection. No email was sent.");
  } catch { throw new Error("Gmail could not verify the connection. Check the App Password and 2-Step Verification settings."); }
  finally { clearTimeout(timer); transport.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
