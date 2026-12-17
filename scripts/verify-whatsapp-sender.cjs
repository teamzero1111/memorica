async function verifyWhatsAppSender(env = process.env, request = fetch) {
  const verifyPosts = env.WHATSAPP_POST_VERIFY_SENDER_ON_BUILD === "true";
  const verifyUpdates = env.WHATSAPP_UPDATE_VERIFY_SENDER_ON_BUILD === "true";
  if (env.VERCEL_ENV !== "production" || (!verifyPosts && !verifyUpdates)) return false;

  const token = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const senderId = env.WHATSAPP_PHONE_NUMBER_ID || "";
  if (!env.WHATSAPP_POST_EXPECTED_PHONE_NUMBER_ID || senderId !== env.WHATSAPP_POST_EXPECTED_PHONE_NUMBER_ID) {
    throw new Error("The configured WhatsApp Phone Number ID does not match the connected Memorica sender.");
  }
  const version = env.WHATSAPP_API_VERSION || "v25.0";
  if (!token || !/^\d+$/.test(senderId) || !/^v\d+\.0$/.test(version)) {
    throw new Error("WhatsApp activation requires a sender ID, Meta access token, and valid API version.");
  }
  function checkActivation(prefix, template) {
    if (env[`${prefix}_TEMPLATE`] !== template || env[`${prefix}_TEMPLATE_LANGUAGE`] !== "en_US" ||
        env[`${prefix}_TEMPLATE_APPROVED`] !== "true" || env.WHATSAPP_TIMELINE_DELIVERY_ENABLED !== "true") {
      throw new Error(`WhatsApp activation requires the approved English (US) template ${template}.`);
    }
    const cutoff = env[`${prefix}_NOTIFICATIONS_START_AT`] || "";
    const cutoffTime = Date.parse(cutoff);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(cutoff) ||
        !Number.isFinite(cutoffTime) || Math.abs(Date.now() - cutoffTime) > 60 * 60 * 1000) {
      throw new Error(`Set a fresh UTC cutoff for ${template} before deploying WhatsApp delivery.`);
    }
  }
  if (verifyPosts) checkActivation("WHATSAPP_POST", "memorica_wedding_timeline_post");
  if (verifyUpdates) checkActivation("WHATSAPP_UPDATE", "memorica_wedding_host_update");
  try {
    const origin = new URL(env.MEMORICA_PUBLIC_URL || "");
    if (origin.protocol !== "https:" || origin.username || origin.password ||
        /^(localhost|127\.|\[|10\.|192\.168\.)/i.test(origin.hostname)) throw new Error();
  } catch {
    throw new Error("WhatsApp activation requires the public HTTPS Memorica URL.");
  }

  let response;
  let data;
  try {
    response = await request(`https://graph.facebook.com/${version}/${senderId}?fields=id`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    data = await response.json();
  } catch {
    throw new Error("Could not verify the WhatsApp sender with Meta. No message was attempted.");
  }
  if (!response.ok || data?.id !== senderId) {
    const code = Number.isInteger(data?.error?.code) ? ` Meta error code ${data.error.code}.` : "";
    throw new Error(`Meta did not verify access to the configured WhatsApp sender.${code}`);
  }
  return true;
}

if (require.main === module) {
  verifyWhatsAppSender().then(verified => {
    if (verified) console.log("Verified the configured WhatsApp sender with Meta using a read-only request. No message was attempted.");
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { verifyWhatsAppSender };
