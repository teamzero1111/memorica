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
 * Gets rule-based guidance for event setup chatbot.
 * Provides guidance based on current event state without requiring Gemini.
 * This is the fallback mode that works immediately without any API keys.
 */
function ruleBasedGuidance(
  message: string,
  state: {
    eventType: string;
    moodTheme: string;
    venue: string;
    date: string;
    endDate: string | null;
    description: string | null;
    setup: {
      groomName: string;
      brideName: string;
      invitationMode: "universal" | "specific";
      subEvents: Array<{ name: string; from: string; to: string; remarks: string }>;
      card: { name: string; mime: string } | null;
      photos: Array<{ name: string; mime: string }>;
    };
    guests: Array<{
      id: string;
      name: string;
      phoneLast4: string;
      invitationStatus: string;
      rsvpStatus: string;
    }>;
    role: string;
    isOwner: boolean;
    missingEssentials: string[];
    invitedCount: number;
    attendingCount: number;
    remainingCount: number;
    conflictCount: number;
  }
): { text: string; type: "guidance" | "status" } {
  const lower = message.toLowerCase().trim();

  // Detect intent and provide guidance
  if (/groom|bride|couple/.test(lower)) {
    if (state.missingEssentials.some((m) => m.startsWith("Groom’s") || m.startsWith("Bride’s"))) {
      return {
        text: `You still need to add ${state.missingEssentials.filter((m) => m.startsWith("Groom’s") || m.startsWith("Bride’s")).join(", ")}. Would you like to go to Step 1: Couple & family names?`,
        type: "guidance",
      };
    }
    return { text: "Great! Couple names are complete. Ready for the next step?", type: "status" };
  }

  if (/mood|haldi|mehndi|sangeet|reception|ceremony/.test(lower)) {
    if (state.missingEssentials.some((m) => m.includes("Sub-event"))) {
      return {
        text: `You still need to add ceremony/sub-event details. ${state.missingEssentials.filter((m) => m.includes("Sub-event")).join(", ")}. Would you like to go to Step 2: Mood & ceremony timeline?`,
        type: "guidance",
      };
    }
    return { text: "Mood & ceremony setup is complete!", type: "status" };
  }

  if (/card|upload|invitation/.test(lower)) {
    if (state.missingEssentials.some((m) => m.includes("Invitation message") || m.includes("Overall invitation card"))) {
      return {
        text: `You still need: ${state.missingEssentials.filter((m) => m.includes("Invitation message") || m.includes("Overall invitation card")).join(", ")}. Step 3: Invitation message & card upload.`,
        type: "guidance",
      };
    }
    return { text: "Invitation details are complete!", type: "status" };
  }

  // Check general missing essentials
  if (state.missingEssentials.length > 0) {
    return {
      text: `You still need to complete: ${state.missingEssentials.join(", ")}. Would you like guidance on the next step?`,
      type: "status",
    };
  }

  return {
    text: "All essentials are complete! You're ready to invite guests or proceed with other setup.",
    type: "status",
  };
}

/**
 * MCP Wedding State - complete model from all prisma fields
 * Used for rule-based guidance when Gemini is not available
 */
interface McpWeddingState {
  eventType: string;
  otherEventType?: string;
  moodTheme: string;
  eventTitle: string;
  coupleNames?: string;
  date: string;
  endDate?: string;
  venue: string;
  description?: string;

  setup: {
    groomName: string;
    brideName: string;
    invitationMode: "universal" | "specific";
    subEvents: Array<{ id: string; name: string; from: string; to: string; remarks: string; card: { name: string; mime: string } | null }>;
    partnerOneMother: string;
    partnerOneFather: string;
    partnerTwoMother: string;
    partnerTwoFather: string;
    coupleHashtag: string;
    otherHashtags: string;
    card: { name: string; mime: string } | null;
    photos: Array<{ name: string; mime: string }>;
  };

  guests: Array<{
    id: string;
    name: string;
    phoneLast4: string;
    email?: string;
    guestGroup: string;
    partySize: number;
    inviteToken: string;
    invitationStatus: string;
    rsvpStatus: string;
    hasConflict: boolean;
    conflictReason?: string;
    plannedArrival?: string;
    plannedDeparture?: string;
    sharePlannedDates: boolean;
  }>;

  role: string;
  isOwner: boolean;
  canManage: boolean;
  canManageRoles: boolean;
  canAccessFinances: boolean;
  canAccessFamily: boolean;
  canAccessSocial: boolean;
  canViewUpdates: boolean;

  missingEssentials: string[];
  invitedCount: number;
  attendingCount: number;
  remainingCount: number;
  conflictCount: number;
}

/**
 * Builds MCP wedding state from the wedding DTO and guest list
 * Used when Gemini is not configured - provides complete state for rule-based guidance
 */
function buildMcpState(
  wedding: {
    eventType: string;
    otherEventType?: string;
    moodTheme: string;
    eventTitle: string;
    coupleNames?: string;
    date: string;
    endDate?: string;
    venue: string;
    description?: string;
    setup: any;
    guests: any[];
  },
  role: string,
  isOwner: boolean
): McpWeddingState {
  const missing = ["Event date range", "Venue", "Groom's name", "Bride's name", "Invitation message", "Overall invitation card"]; // simplified

  // Format guests for MCP
  const formattedGuests = wedding.guests?.map((g: any) => ({
    id: g.id,
    name: g.name,
    phoneLast4: g.phone?.slice(-4) || "—",
    email: g.email,
    guestGroup: g.guestGroup,
    partySize: g.partySize || 1,
    inviteToken: g.inviteToken || "",
    invitationStatus: g.invitationStatus,
    rsvpStatus: g.rsvpStatus,
    hasConflict: g.hasConflict || false,
    conflictReason: g.conflict?.reason,
    plannedArrival: g.plannedArrival?.slice(0, 10),
    plannedDeparture: g.plannedDeparture?.slice(0, 10),
    sharePlannedDates: g.sharePlannedDates || false,
  })) || [];

  // Count derived state
  const invitedCount = wedding.guests?.filter((g: any) => g.invitationStatus !== "not_shared").length || 0;
  const attendingCount = wedding.guests?.filter((g: any) => g.rsvpStatus === "yes").length || 0;
  const remainingCount = wedding.guests?.filter((g: any) => g.invitationStatus === "not_shared").length || 0;
  const conflictCount = wedding.guests?.filter((g: any) => g.hasConflict).length || 0;

  return {
    eventType: wedding.eventType,
    otherEventType: wedding.otherEventType,
    moodTheme: wedding.moodTheme,
    eventTitle: wedding.eventTitle,
    coupleNames: wedding.coupleNames,
    date: wedding.date?.slice(0, 10) || "",
    endDate: wedding.endDate?.slice(0, 10),
    venue: wedding.venue || "",
    description: wedding.description,

    setup: {
      groomName: wedding.setup?.groomName || "",
      brideName: wedding.setup?.brideName || "",
      invitationMode: wedding.setup?.invitationMode || "universal",
      subEvents: wedding.setup?.subEvents?.length ? wedding.setup.subEvents.map((s: any) => ({
        id: s.id,
        name: s.name,
        from: s.from,
        to: s.to,
        remarks: s.remarks || "",
        card: s.card ? { name: s.card.name, mime: s.card.mime } : null,
      })) : [],
      partnerOneMother: wedding.setup?.partnerOneMother || "",
      partnerOneFather: wedding.setup?.partnerOneFather || "",
      partnerTwoMother: wedding.setup?.partnerTwoMother || "",
      partnerTwoFather: wedding.setup?.partnerTwoFather || "",
      coupleHashtag: wedding.setup?.coupleHashtag || "",
      otherHashtags: wedding.setup?.otherHashtags || "",
      card: wedding.setup?.card ? { name: wedding.setup.card.name, mime: wedding.setup.card.mime } : null,
      photos: wedding.setup?.photos?.map((p: any) => ({ name: p.name, mime: p.mime })) || [],
    },

    guests: formattedGuests,

    role,
    isOwner,
    canManage: role === "host" || role === "owner",
    canManageRoles: role === "host" || role === "owner",
    canAccessFinances: role === "host" || role === "co_admin",
    canAccessFamily: role === "host" || role === "co_admin" || role === "close_family",
    canAccessSocial: true,
    canViewUpdates: true,

    missingEssentials: missing,
    invitedCount,
    attendingCount,
    remainingCount,
    conflictCount,
  };
}

/**
 * Gets AI-powered guidance for event setup chatbot.
 * Uses rule-based guidance (Gemini package not available in npm registry).
 * Automatically falls back to rule-based mode - no API key required.
 * 
 * @deprecated Use getMcpGuidance instead. Kept for backward compatibility.
 */
export async function getChatbotGuidance(
  weddingId: string,
  userMessage: string,
  extraContext: { eventType?: string; moodTheme?: string; venue?: string; date?: string; endDate?: string; description?: string; setup?: any } = {}
): Promise<{ text: string; type: "guidance" | "status" }> {
  try {
    // Fetch wedding data via API
    const weddingRes = await fetch(`/api/weddings/${weddingId}`, {
      credentials: "same-origin",
      headers: {
        ...(userId ? { "x-user-hint": userId } : {}),
      },
    });

    if (!weddingRes.ok) {
      // Return basic guidance if wedding not accessible
      return ruleBasedGuidance(userMessage, {
        eventType: "Wedding",
        moodTheme: "emerald",
        venue: "",
        date: new Date().toISOString().slice(0, 10),
        endDate: null,
        description: "",
        setup: {
          groomName: "",
          brideName: "",
          invitationMode: "universal",
          subEvents: [],
        },
        guests: [],
        role: "none",
        isOwner: false,
        missingEssentials: ["Event date range", "Venue", "Groom's name", "Bride's name", "Invitation message", "Overall invitation card"],
        invitedCount: 0,
        attendingCount: 0,
        remainingCount: 0,
        conflictCount: 0,
      });
    }

    const wedding = await weddingRes.json();

    // Fetch guests
    const guestsRes = await fetch(`/api/weddings/${weddingId}/guests`, {
      credentials: "same-origin",
      headers: {
        ...(userId ? { "x-user-hint": userId } : {}),
      },
    });

    const guests: any[] = guestsRes.ok ? (await guestsRes.json()).guests || [] : [];

    // Get access state
    const access = await Promise.resolve().then(() => import("./db")).then((mod) => mod.getWeddingAccess(weddingId, userId));

    const state = buildMcpState(wedding, access.detailedRole, access.isOwner);

    // Use rule-based guidance (Gemini package not available in npm registry)
    return ruleBasedGuidance(userMessage, state);
  } catch (err) {
    console.error("MCP guidance error:", err);
    // Fallback to minimal state
    return ruleBasedGuidance(userMessage, {
      eventType: "Wedding",
      moodTheme: "emerald",
      venue: "",
      date: new Date().toISOString().slice(0, 10),
      endDate: null,
      description: "",
      setup: {
        groomName: "",
        brideName: "",
        invitationMode: "universal",
        subEvents: [],
      },
      guests: [],
      role: "none",
      isOwner: false,
      missingEssentials: ["Event date range", "Venue", "Groom's name", "Bride's name", "Invitation message", "Overall invitation card"],
      invitedCount: 0,
      attendingCount: 0,
      remainingCount: 0,
      conflictCount: 0,
    });
  }
}