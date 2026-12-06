import { validEmail } from "./contact-validation";

export function coAdminEmailConfiguration() {
  const apiKey = process.env.RESEND_API_KEY?.trim() || "";
  const from = process.env.EMAIL_FROM?.trim() || "";
  const address = /<([^<>]+)>$/.exec(from)?.[1] || from;
  let origin = "";
  try {
    const url = new URL(process.env.MEMORICA_PUBLIC_URL || "");
    if (url.protocol === "https:" || (process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) origin = url.origin;
  } catch { /* Configuration is reported without exposing values. */ }
  const gmailUser = process.env.GMAIL_USER?.trim().toLowerCase() || "";
  const gmailPassword = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
  const provider = process.env.EMAIL_PROVIDER?.trim().toLowerCase() || (gmailUser ? "gmail" : "resend");
  const ready = Boolean(origin) && (provider === "gmail"
    ? validEmail(gmailUser) && /@(?:gmail|googlemail)\.com$/i.test(gmailUser) && /^[A-Za-z0-9]{16}$/.test(gmailPassword)
    : provider === "resend" && apiKey.startsWith("re_") && apiKey.length > 20 && validEmail(address) && !/@yourdomain\.com$/i.test(address) && !/[\r\n]/.test(from));
  return { ready, provider, apiKey, from: provider === "gmail" ? `Memorica <${gmailUser}>` : from, origin, gmailUser, gmailPassword };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

export async function sendCoAdminEmail(params: {
  email: string; name: string; eventTitle: string; inviterName: string;
  acceptanceUrl: string; attemptId: string;
}): Promise<string> {
  const config = coAdminEmailConfiguration();
  if (!config.ready) throw new Error("Organizer email sending has not been configured yet.");
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const text = `Hi ${params.name},\n\n${params.inviterName} invited you to help organize ${params.eventTitle} on Memorica.\n\nYou can manage the guest list and send invitations together. Sign in with the Google account for this invited email address, then accept:\n${params.acceptanceUrl}\n\nThis invitation expires in 7 days. If you weren't expecting it, you can ignore this email.\n\nMemorica`;
    const message = {
        from: config.from, to: [params.email], subject: `Help organize ${params.eventTitle.replace(/[\r\n]/g, " ").slice(0, 140)} on Memorica`, text,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1c1917;padding:28px"><h1 style="color:#047857">You're invited to organize</h1><p>Hi ${escapeHtml(params.name)},</p><p>${escapeHtml(params.inviterName)} invited you to be a co-admin for <strong>${escapeHtml(params.eventTitle)}</strong>.</p><p>Manage the guest list and send invitations together. Sign in with the Google account for your invited email, then accept.</p><p><a style="display:inline-block;padding:14px 20px;background:#047857;color:white;border-radius:12px;text-decoration:none" href="${escapeHtml(params.acceptanceUrl)}">Accept co-admin invitation</a></p><p>This invitation expires in 7 days. You can ignore it if you weren't expecting it.</p><p>Memorica</p></div>`,
      };
    if (config.provider === "gmail") {
      const { sendGmailEmail } = await import("./gmail-email");
      return await sendGmailEmail(message, config.gmailUser, config.gmailPassword);
    }
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 12000);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: controller.signal,
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `co-admin/${params.attemptId}` },
      body: JSON.stringify(message),
    });
    // Provider errors can contain private details; never return or log them.
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok || !result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string") throw new Error("Email could not be confirmed. Check the sender setup and retry from the pending invitation.");
    return result.id;
  } catch {
    throw new Error("Email could not be confirmed. Check the sender setup and retry from the pending invitation.");
  } finally { if (timeout) clearTimeout(timeout); }
}
