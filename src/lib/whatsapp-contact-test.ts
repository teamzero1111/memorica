// Server-only, deliberately restricted to one event for a review-only iPhone pilot.
// Never store raw messages, sender profiles, emails, addresses or downloaded media.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { prisma } from "@/lib/prisma";
import { deliveryReportingConfig } from "@/lib/whatsapp-delivery";

export const CONTACT_TEST_EVENT_ID = "cmxkmnxqo0002vac30rceqnum";
const pilotPhoneNumberId = "1496746570177900";
const pilotNumber = "918123643132";
const durationMs = 20 * 60 * 1000;
const maxContacts = 5;
const maxReceipts = 10;
const codePrefix = "MEMORICA TEST ";
const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

function senderHash(phone: string) {
  const secret = process.env.SESSION_SECRET || "";
  if (secret.length < 32 || secret.startsWith("replace")) throw new Error("Test configuration unavailable.");
  return createHmac("sha256", secret).update(`contact-pilot:${phone}`).digest("hex");
}

export function contactTestReady() {
  const config = deliveryReportingConfig();
  const secret = process.env.SESSION_SECRET || "";
  return config.configured && config.phoneNumberId === pilotPhoneNumberId && secret.length >= 32 && !secret.startsWith("replace");
}

export async function clearExpiredContactTests() {
  // Staging is inaccessible at expiry, and removed on the next test/webhook request.
  await prisma.whatsAppContactTest.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}

export async function startContactTest(userId: string, weddingId: string, phone: string) {
  if (weddingId !== CONTACT_TEST_EVENT_ID || !contactTestReady()) throw new Error("Test unavailable.");
  await clearExpiredContactTests();
  const code = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + durationMs);
  // Unique user/sender constraints prevent two active destinations for one sender.
  await prisma.whatsAppContactTest.create({ data: {
    userId, weddingId, codeHash: hashCode(code), senderHash: senderHash(phone),
    phoneNumberId: pilotPhoneNumberId, expiresAt,
  } });
  return {
    expiresAt: expiresAt.toISOString(),
    whatsappUrl: `https://wa.me/${pilotNumber}?text=${encodeURIComponent(codePrefix + code)}`,
  };
}

export async function readContactTest(userId: string, weddingId: string) {
  await clearExpiredContactTests();
  const test = await prisma.whatsAppContactTest.findFirst({
    where: { userId, weddingId, expiresAt: { gt: new Date() } },
    include: { contacts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] }, receipts: { orderBy: { createdAt: "desc" } } },
  });
  if (!test) return null;
  return {
    expiresAt: test.expiresAt.toISOString(), linked: Boolean(test.linkedAt),
    contacts: test.contacts.map(({ name, phone }) => ({ name, phone })),
    messagesReceived: test.receipts.length,
    skipped: test.receipts.reduce((sum, row) => sum + row.skipped, 0),
    unsupported: test.receipts.some(row => row.kind === "document" || row.kind === "other"),
  };
}

export async function deleteContactTest(userId: string, weddingId: string) {
  await prisma.whatsAppContactTest.deleteMany({ where: { userId, weddingId } });
}

// Meta's contact-card payload nests shared contacts under messages[].contacts.
// value.contacts contains the sender's profile and must never be imported.
export function parseTestContactCards(value: unknown) {
  const contacts: { name: string; phone: string }[] = [];
  let skipped = 0;
  for (const cardValue of list(value).slice(0, 20)) {
    const card = object(cardValue), nameParts = object(card.name);
    const fullName = typeof nameParts.formatted_name === "string" ? nameParts.formatted_name :
      [nameParts.first_name, nameParts.last_name].filter(part => typeof part === "string").join(" ");
    const name = fullName.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    const phones = list(card.phones).slice(0, 5);
    if (!name || !phones.length) { skipped++; continue; }
    for (const value of phones) {
      const phone = object(value);
      const raw = typeof phone.phone === "string" ? phone.phone : typeof phone.wa_id === "string" ? `+${phone.wa_id}` : "";
      // Do not feed arbitrary card strings to a permissive number extractor.
      const parsed = raw.length <= 80 && /^\+?[\d\s().-]+$/.test(raw.trim()) ? parsePhoneNumberFromString(raw, "IN") : undefined;
      if (!parsed?.isValid()) { skipped++; continue; }
      contacts.push({ name, phone: parsed.number });
    }
  }
  return { contacts, skipped };
}

type Incoming = { sender: string; id: string; at: Date; item: Record<string, unknown> };

export async function receiveContactTestMessages(payload: unknown) {
  if (!contactTestReady()) return;
  const config = deliveryReportingConfig(), root = object(payload);
  if (root.object !== "whatsapp_business_account") return;
  const messages: Incoming[] = [];
  for (const entryValue of list(root.entry)) {
    const entry = object(entryValue);
    if (config.businessAccountId && entry.id !== config.businessAccountId) continue;
    for (const changeValue of list(entry.changes)) {
      const change = object(changeValue), value = object(change.value);
      if (change.field !== "messages" || object(value.metadata).phone_number_id !== pilotPhoneNumberId) continue;
      for (const message of list(value.messages)) {
        const item = object(message);
        // Phone-specific pilot: do not guess identities when Meta hides the sender's phone.
        if (typeof item.from !== "string" || !/^\d{7,15}$/.test(item.from) ||
            typeof item.id !== "string" || !item.id.startsWith("wamid.") || item.id.length > 512 ||
            typeof item.timestamp !== "string" || !/^\d{1,12}$/.test(item.timestamp)) continue;
        const at = new Date(Number(item.timestamp) * 1000);
        if (!Number.isFinite(at.getTime()) || at.getTime() > Date.now() + 60_000) continue;
        messages.push({ sender: senderHash(`+${item.from}`), id: item.id, at, item });
      }
    }
  }
  // Existing delivery-only notifications do not query pilot tables.
  if (!messages.length) return;
  await clearExpiredContactTests();
  // Link codes before cards when both occur in the same notification.
  messages.sort((a, b) => Number(b.item.type === "text") - Number(a.item.type === "text"));
  for (const message of messages) {
    await prisma.$transaction(async tx => {
      const candidate = await tx.whatsAppContactTest.findUnique({ where: { senderHash: message.sender } });
      if (!candidate) return;
      await tx.$queryRaw`SELECT "id" FROM "WhatsAppContactTest" WHERE "id" = ${candidate.id} FOR UPDATE`;
      const test = await tx.whatsAppContactTest.findUnique({ where: { id: candidate.id }, include: { user: true, wedding: true } });
      if (!test || test.expiresAt.getTime() <= Date.now() || test.weddingId !== CONTACT_TEST_EVENT_ID ||
          test.phoneNumberId !== pilotPhoneNumberId || test.wedding.ownerUserId !== test.userId ||
          test.user.accountStatus !== "verified" || !test.user.googleSub || !test.user.email ||
          message.at.getTime() < Math.floor(test.createdAt.getTime() / 1000) * 1000 || message.at >= test.expiresAt) return;
      if (await tx.whatsAppContactTestReceipt.findUnique({ where: { messageId: message.id } })) return;
      const body = object(message.item.text).body;
      if (message.item.type === "text") {
        const match = typeof body === "string" ? /^MEMORICA TEST ([a-f0-9]{32})$/.exec(body.trim()) : null;
        if (!match || hashCode(match[1]) !== test.codeHash || test.linkedAt) return;
        await tx.whatsAppContactTest.update({ where: { id: test.id }, data: { linkedAt: message.at } });
        await tx.whatsAppContactTestReceipt.create({ data: { testId: test.id, messageId: message.id, kind: "code" } });
        return;
      }
      if (!test.linkedAt) {
        // A card can arrive ahead of the earlier code webhook. Ask Meta to retry;
        // nothing is retained until the signed code notification links the test.
        if (message.item.type === "contacts") throw new Error("Awaiting earlier code notification.");
        return;
      }
      if (message.at < test.linkedAt || await tx.whatsAppContactTestReceipt.count({ where: { testId: test.id } }) >= maxReceipts) return;
      const kind = message.item.type === "contacts" ? "contacts" : message.item.type === "document" ? "document" : "other";
      const parsed = kind === "contacts" ? parseTestContactCards(message.item.contacts) : { contacts: [], skipped: 0 };
      let skipped = parsed.skipped;
      let count = await tx.whatsAppContactTestContact.count({ where: { testId: test.id } });
      for (const contact of parsed.contacts) {
        if (count >= maxContacts) { skipped++; continue; }
        const result = await tx.whatsAppContactTestContact.createMany({ data: [{ testId: test.id, ...contact }], skipDuplicates: true });
        if (result.count) count++; else skipped++;
      }
      await tx.whatsAppContactTestReceipt.create({ data: { testId: test.id, messageId: message.id, kind, skipped } });
    });
  }
}
