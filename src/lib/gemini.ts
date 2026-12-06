"use server";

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

/**
 * Gets AI-powered guidance for event setup chatbot using Google Gen AI SDK.
 * Uses @google/genai SDK. Falls back to rule-based mode if API key not configured or module not available.
 * 
 * @deprecated Rule-based mode works immediately without any API key installation.
 */
export async function getGeminiGuidance(
  weddingId: string,
  userMessage: string,
  extraContext: { eventType?: string; moodTheme?: string; venue?: string; date?: string; endDate?: string; description?: string; setup?: any } = {}
): Promise<{ text: string; type: "guidance" | "status" }> {
  try {
    // Use the Gemini REST API directly to avoid a runtime SDK/package dependency.
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      // No API key - fall back to rule-based mode
      return ruleBasedGuidanceFallback(weddingId, userMessage, extraContext);
    }

    // Build the prompt with current event state
    const weddingRes = await fetch(`/api/weddings/${weddingId}`, {
      credentials: "same-origin",
    });
    
    if (!weddingRes.ok) {
      return ruleBasedGuidanceFallback(weddingId, userMessage, extraContext);
    }
    
    const wedding = await weddingRes.json();
    
    const systemPrompt = `You are Memorica's AI celebration assistant. Help the host manage their event. 
    
    Only Wedding creation is available. Mood is automatic. Setup is couple names, optional custom ceremonies, then mandatory overall invitation card with per-ceremony reuse or specific cards. No invitation message input. Guests default to Remaining, then RSVP pending after invitation and Yes/No after replying. Budget, bookings, close-family, social/photos and live updates are hidden. Do not suggest them. WhatsApp RSVP reminders are not available yet.

    Current event state:
    - Event Type: ${wedding.eventType} - ${wedding.eventTitle}
    - Mood: ${wedding.moodTheme}
    - Venue: ${wedding.venue}
    - Date: ${wedding.date} - ${wedding.endDate || "single day"}
    - Guests: ${wedding.guests?.length || 0} total
    - Role: host/co_admin/close_family/guest
    
    User said: "${userMessage}"
    
    Respond naturally, grounded in the current state. Provide specific guidance or take action.
    Keep under 30 words for step guidance. 40-50 words for complex flows.
    Never ask for or store PII. Phone: last 4 digits only. INR: ₹ format.
    Be warm and conversational.
    
    Return just the text response, no JSON wrapper needed.`;
    
    const prompt = `${systemPrompt}\n\nProvide guidance based on the user's message and current event state.`;
    
    const result = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gemini-1.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
    });
    
    if (!result.ok) {
      throw new Error("Gemini API error: " + result.statusText);
    }
    
    const json = await result.json();
    const response = json.response?.[0]?.text;
    return { text: response, type: "guidance" };
  } catch (err) {
    // Any error (module not found, API key missing, API error) falls back to rule-based
    console.error("Gemini guidance error, falling back to rule-based:", err);
    return ruleBasedGuidanceFallback(weddingId, userMessage, extraContext);
  }
}

/**
 * Rule-based guidance fallback - works immediately without any API key or npm package
 * Provides guidance based on current event state using only existing code
 */
function ruleBasedGuidanceFallback(
  weddingId: string,
  userMessage: string,
  extraContext: { eventType?: string; moodTheme?: string; venue?: string; date?: string; endDate?: string; description?: string; setup?: any } = {}
): Promise<{ text: string; type: "guidance" | "status" }> {
  // Fetch wedding state
  return new Promise(async (resolve) => {
    try {
      const weddingRes = await fetch(`/api/weddings/${weddingId}`, {
        credentials: "same-origin",
      });
      
      if (!weddingRes.ok) {
        resolve({
          text: "👋 Hello! I'm your Memorica celebration assistant. I can guide you through setting up your event step by step. How can I help you today?",
          type: "status",
        });
        return;
      }
      
      const wedding = await weddingRes.json();
      
      // Fetch guests
      const guestsRes = await fetch(`/api/weddings/${weddingId}/guests`, {
        credentials: "same-origin",
      });
      const guests: any[] = guestsRes.ok ? (await guestsRes.json()).guests || [] : [];
      
      // Build state for rule-based guidance
      const missing = ["Event date range", "Venue", "Groom's name", "Bride's name", "Overall invitation card"]; // simplified
      const guestCount = guests.length;
      const attendingCount = guests.filter((g: any) => g.rsvpStatus === "yes").length;
      const guestSummary = guestCount > 0 ? `${guestCount} guests invited${attendingCount > 0 ? ` • ${attendingCount} attending` : ""}` : "No guests invited yet";
      
      const setup = wedding.setup || {};
      
      const stateText = `
Event: ${wedding.eventType} - ${wedding.eventTitle}
Mood: ${wedding.moodTheme}
Venue: ${wedding.venue}
Date: ${wedding.date} - ${wedding.endDate || "single day"}
Guests: ${guestSummary}
Setup: groom="${wedding.setup?.groomName || ""}", bride="${wedding.setup?.brideName || ""}", ${wedding.setup?.subEvents?.length || 0} subEvents, mode="${wedding.setup?.invitationMode || "universal"}"
Missing: ${missing.join(", ")}
      `.trim();
      
      // Simple keyword-based guidance
      const lower = userMessage.toLowerCase().trim();
      
      if (/grow|bride|couple/.test(lower)) {
        if (missing.some((m) => m.startsWith("Groom's") || m.startsWith("Bride's"))) {
          resolve({
            text: `You still need to add ${missing.filter((m) => m.startsWith("Groom's") || m.startsWith("Bride's")).join(", ")}. Would you like to go to Step 1: Couple & family names?`,
            type: "guidance",
          });
        } else {
          resolve({ text: "Great! Couple names are complete. Ready for the next step?", type: "status" });
        }
      } else if (/mood|haldi|mehndi|sangeet|reception/.test(lower)) {
        if (missing.some((m) => m.includes("Sub-event"))) {
          resolve({
            text: `You still need to add ceremony/sub-event details. ${missing.filter((m) => m.includes("Sub-event")).join(", ")}. Step 2: Event breakup (optional)?`,
            type: "guidance",
          });
        } else {
          resolve({ text: "Event breakup is optional. Use Add custom ceremony to add separate functions.", type: "status" });
        }
      } else if (/card|upload|invitation/.test(lower)) {
        if (missing.some((m) => /invitation card/i.test(m))) {
          resolve({
            text: `You still need: ${missing.filter((m) => /invitation card/i.test(m)).join(", ")}. Step 3: Overall invitation and ceremony cards.`,
            type: "guidance",
          });
        } else {
          resolve({ text: "Invitation details are complete!", type: "status" });
        }
      } else if (missing.length > 0) {
        resolve({
          text: `You still need to complete: ${missing.join(", ")}. Would you like guidance on the next step?`,
          type: "status",
        });
      } else {
        resolve({ text: "All essentials are complete! You're ready to invite guests or proceed with other setup.", type: "status" });
      }
    } catch (err) {
      console.error("Rule-based fallback error:", err);
      resolve({
        text: "👋 Hello! I'm your Memorica celebration assistant. I can guide you through setting up your event step by step. How can I help you today?",
        type: "status",
      });
    }
  });
}