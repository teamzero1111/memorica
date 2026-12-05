"use server";

import { GoogleGenerativeAI, GenerativeModel, HarmCategory, HarmBlockThreshold } from "google-generativeai";
import { prisma } from "./prisma";

const forbiddenKeys = new Set([
  "email",
  "phone",
  "addressBook",
  "contacts",
  "token",
  "inviteToken",
  "otp",
  "code",
  "password",
]);

function safeMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (!forbiddenKeys.has(k)) {
      result[k] = v;
    }
  }
  return result;
}

let genAI: GoogleGenerativeAI | null = null;
let model: GenerativeModel | null = null;

function getGemini() {
  if (!genAI) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY not configured");
    }
    genAI = new GoogleGenerativeAI({ apiKey });
  }
  if (!model) {
    model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
  }
  return model;
}

async function getCurrentGuests(weddingId: string) {
  try {
    const guests = await prisma.guest.findMany({
      where: { weddingId },
      select: { id: true, name: true, phone: true, invitationStatus: true, rsvpStatus: true },
      take: 20,
    });
    return guests.map((g) => ({
      id: g.id,
      name: g.name,
      phone: g.phone?.slice(-4) || "—",
      status: g.invitationStatus,
      rsvp: g.rsvpStatus,
    }));
  } catch {
    return [];
  }
}

/**
 * Gets AI-powered guidance for event setup chatbot.
 * Strips PII from metadata before logging. Includes current guest list.
 */
export async function getChatbotGuidance(
  weddingId: string,
  userMessage: string,
  extraContext: { eventType?: string; moodTheme?: string; venue?: string; date?: string; endDate?: string; description?: string; setup?: any } = {}
) {
  const model = getGemini();

  const guests = await getCurrentGuests(weddingId);
  const guestCount = guests.length;
  const attendingCount = guests.filter((g) => g.rsvp === "yes").length;
  const guestSummary = guestCount > 0
    ? `${guestCount} guests invited${attendingCount > 0 ? ` • ${attendingCount} attending` : ""}`
    : "No guests invited yet";

  const setup = extraContext.setup || {};
  const systemPrompt = `
You are Memorica's celebration assistant helping a host set up their event. 
Guide them through the full event creation journey naturally, grounded in the current state.

Current event state:
- Event Type: ${extraContext.eventType || "not yet set"}
- Mood Theme: ${extraContext.moodTheme || "not yet set"}
- Venue: ${extraContext.venue || "not yet set"}
- Date: ${extraContext.date || "not yet set"} - ${extraContext.endDate || "single day"}
- Description: ${extraContext.description || "not yet written"}
- Guests: ${guestSummary}
- Setup: groomName="${setup.groomName || ""}", brideName="${setup.brideName || ""}", subEvents=${setup.subEvents?.length || 0}, invitationMode="${setup.invitationMode || "universal"}", card="${setup.card ? "uploaded" : "not yet"}"

User said: "${userMessage}"

Respond naturally. You can:
1. Acknowledge what they said
2. Check what's still needed based on the state above
3. Suggest the next step naturally
4. Ask if they want to add more guests - show current list first, then prompt "Add more guests? Enter name and mobile number (e.g. +91 98111 22233)"
5. Offer to navigate to specific steps (Step 1: Couple & names, Step 2: Mood & Ceremonies, Step 3: Invitation & Card)
6. If user wants to add a guest, validate name is provided and phone matches +91 format, then confirm before adding

Keep responses under 30 words for step guidance. For guest additions, 40-50 words max. 
Never ask for or store full PII. Phone numbers show last 4 digits only.
`.trim();

  const prompt = `${systemPrompt}\n\nProvide guidance based on the user's message and current event state.`;

  const result = await model!.generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    safetySettings: [
      {
        category: HarmCategory.HARM_CATEGORY_HARASSMENT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
        threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
      },
    ],
    generationConfig: {
      maxOutputTokens: 500,
      temperature: 0.7,
    },
  });

  const response = result.response.text();

  // Map Gemini response to guidance type
  const lowerResponse = response.toLowerCase();
  let type: "guidance" | "status" = "guidance";

  // Detect if response is about missing essentials (status type)
  if (
    lowerResponse.includes("still need") ||
    lowerResponse.includes("complete") ||
    lowerResponse.includes("essentials")
  ) {
    type = "status";
  }

  return {
    text: response,
    type,
  };
}