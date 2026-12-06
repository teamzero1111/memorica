import nodemailer from "nodemailer";

export async function sendGmailEmail(message: { from: string; to: string[]; subject: string; text: string; html: string }, user: string, appPassword: string): Promise<string> {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user, pass: appPassword },
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    logger: false, debug: false,
    disableFileAccess: true, disableUrlAccess: true,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      transport.sendMail(message),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { transport.close(); reject(new Error("Email send timed out.")); }, 20000); }),
    ]);
    if (!result.messageId || !result.accepted.some(address => String(address).toLowerCase() === message.to[0].toLowerCase())) throw new Error("Email was not accepted.");
    return result.messageId;
  } catch {
    // SMTP errors may contain credentials, addresses or provider responses.
    throw new Error("Email sending could not be confirmed. Check the Gmail setup before trying again.");
  } finally { if (timer) clearTimeout(timer); transport.close(); }
}
