import { getWeddingAccess } from "@/lib/db";
import { missingEventDetails } from "@/lib/event-setup";
import type { NextRequest } from "next/server";
import { getGeminiGuidance } from "@/lib/gemini";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    const { weddingId, message } = await req.json();

    if (!weddingId || !message) {
      return new Response(JSON.stringify({ error: "weddingId and message required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const { user: authUser } = await (await import("@/components/AuthProvider")).useAuth();

    const access = await getWeddingAccess(weddingId, authUser?.id ?? null);
    if (!access.wedding) {
      return new Response(JSON.stringify({ error: "Wedding not found or access denied" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    const wedding = access.wedding;

    // Build extra context for Gemini from current wedding state
    const missing = missingEventDetails(wedding);
    const essentialMissing = missing.filter(
      (m: string) =>
        m.startsWith("Groom's") ||
        m.startsWith("Bride's") ||
        m.startsWith("Sub-event") ||
        m.includes("Event date range") ||
        m.includes("Venue") ||
        m.includes("Invitation message") ||
        m.includes("Overall invitation card") ||
        m.includes("Invitation card:")
    );

    const setup = wedding.setup;

    const extraContext = {
      eventType: wedding.eventType,
      moodTheme: wedding.moodTheme,
      venue: wedding.venue,
      date: Object.keys(wedding).find((k: string) => k.includes("date")) ? String(wedding.date).slice(0, 10) : "",
      endDate: wedding.endDate ? String(wedding.endDate).slice(0, 10) : undefined,
      description: wedding.description || undefined,
      setup: {
        groomName: setup.groomName,
        brideName: setup.brideName,
        subEvents: setup.subEvents?.length ? setup.subEvents.map((s: any) => ({ name: s.name, from: s.from, to: s.to })) : [],
        invitationMode: setup.invitationMode,
        card: setup.card ? { name: setup.card.name, mime: setup.card.mime } : null,
      },
    };

    // Get AI-powered guidance (Gemini or rule-based fallback)
    let guidance: { text: string; type: string };
    try {
      guidance = await getGeminiGuidance(wedding.id, message, extraContext);
    } catch (err) {
      // Fall back to rule-based if Gemini not configured
      guidance = {
        text: "👋 Hello! I'm your Memorica celebration assistant. I can guide you through setting up your event step by step. How can I help you today?",
        type: "status",
      };
    }

    return new Response(JSON.stringify({ ...guidance, type: guidance.type || "status" }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Chatbot error:", err);
    return new Response(JSON.stringify({ error: "Internal server error", type: "status" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}