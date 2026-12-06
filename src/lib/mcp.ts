"use server";

import { getWeddingAccess } from "./db";
import { missingEventDetails } from "./event-setup";
import type { WeddingDTO, GuestDTO } from "./types";

/**
 * MCP Wedding State - complete model from all prisma fields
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
 */
function buildMcpState(
  wedding: WeddingDTO,
  guests: GuestDTO[],
  role: string,
  isOwner: boolean
): McpWeddingState {
  const setup = wedding.setup;
  const missing = missingEventDetails(wedding);

  // Format guests for MCP
  const formattedGuests = guests.map((g) => ({
    id: g.id,
    name: g.name,
    phoneLast4: g.phone?.slice(-4) || "—",
    email: g.email ?? undefined,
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
  }));

  // Count derived state
  const invitedCount = guests.filter((g) => g.invitationStatus !== "not_shared").length;
  const attendingCount = guests.filter((g) => g.rsvpStatus === "yes").length;
  const remainingCount = guests.filter((g) => g.invitationStatus === "not_shared").length;
  const conflictCount = guests.filter((g) => g.hasConflict).length;

  return {
    eventType: wedding.eventType,
    otherEventType: wedding.otherEventType,
    moodTheme: wedding.moodTheme,
    eventTitle: wedding.eventTitle,
    coupleNames: wedding.coupleNames,
    date: wedding.date?.slice(0, 10) || "",
    endDate: wedding.endDate?.slice(0, 10) ?? undefined,
    venue: wedding.venue || "",
    description: wedding.description ?? undefined,

    setup: {
      groomName: setup.groomName,
      brideName: setup.brideName,
      invitationMode: setup.invitationMode,
      subEvents: setup.subEvents?.length ? setup.subEvents.map((s: any) => ({
        id: s.id,
        name: s.name,
        from: s.from,
        to: s.to,
        remarks: s.remarks || "",
        card: s.card ? { name: s.card.name, mime: s.card.mime } : null,
      })) : [],
      partnerOneMother: setup.partnerOneMother,
      partnerOneFather: setup.partnerOneFather,
      partnerTwoMother: setup.partnerTwoMother,
      partnerTwoFather: setup.partnerTwoFather,
      coupleHashtag: setup.coupleHashtag || "",
      otherHashtags: setup.otherHashtags || "",
      card: setup.card ? { name: setup.card.name, mime: setup.card.mime } : null,
      photos: setup.photos?.map((p: any) => ({ name: p.name, mime: p.mime })) || [],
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
 * Rule-based fallback when Gemini is not configured
 * Provides guidance based on keyword matching and event state
 */
function ruleBasedGuidance(
  message: string,
  state: McpWeddingState
): { text: string; type: string; action?: string } {
  const lower = message.toLowerCase().trim();

  // Detect intent and provide guidance
  if (/groom|bride|couple/.test(lower)) {
    if (state.missingEssentials.some((m) => m.startsWith("Groom’s") || m.startsWith("Bride’s"))) {
      return {
        text: `You still need to add ${state.missingEssentials.filter((m) => m.startsWith("Groom’s") || m.startsWith("Bride’s")).join(", ")}. Would you like to go to Step 1: Couple & family names?`,
        type: "guidance",
      };
    }
    return {
      text: "Great! Couple names are complete. Ready for the next step?",
      type: "status",
    };
  }

  if (/mood|haldi|mehndi|sangeet|reception|ceremony/.test(lower)) {
    if (state.missingEssentials.some((m) => m.includes("Sub-event"))) {
      return {
        text: `You still need to add ceremony/sub-event details. ${state.missingEssentials.filter((m) => m.includes("Sub-event")).join(", ")}. Would you like to go to Step 2: Event breakup (optional)?`,
        type: "guidance",
      };
    }
    return { text: "Event breakup is optional. Use Add custom ceremony if you need separate functions.", type: "status" };
  }

  if (/card|upload|invitation/.test(lower)) {
    if (state.missingEssentials.some((m) => /invitation card/i.test(m))) {
      return {
        text: `You still need: ${state.missingEssentials.filter((m) => /invitation card/i.test(m)).join(", ")}. Step 3: Overall invitation and ceremony cards.`,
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
 * MCP Guidance - main entry point
 * Uses Gemini if configured, otherwise rule-based fallback
 */
export async function getMcpGuidance(
  message: string,
  weddingId: string,
  userId?: string
): Promise<{ text: string; type: string; action?: string }> {
  // Build wedding state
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
      return ruleBasedGuidance(message, {
        eventType: "Wedding",
        moodTheme: "emerald",
        eventTitle: "Celebration",
        date: new Date().toISOString().slice(0, 10),
        endDate: undefined,
        venue: "",
        setup: {
          groomName: "",
          brideName: "",
          invitationMode: "universal",
          subEvents: [],
          partnerOneMother: "",
          partnerOneFather: "",
          partnerTwoMother: "",
          partnerTwoFather: "",
          coupleHashtag: "",
          otherHashtags: "",
          card: null,
          photos: [],
        },
        guests: [],
        role: "none",
        isOwner: false,
        canManage: false,
        canManageRoles: false,
        canAccessFinances: false,
        canAccessFamily: false,
        canAccessSocial: false,
        canViewUpdates: false,
        missingEssentials: ["Event date range", "Venue", "Groom's name", "Bride's name", "Overall invitation card"],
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

    const guests: GuestDTO[] = guestsRes.ok ? (await guestsRes.json()).guests || [] : [];

    // Get access state
    const access = await getWeddingAccess(weddingId, userId);

    const state = buildMcpState(wedding, guests, access.detailedRole, access.isOwner);

    // Try Gemini if available, otherwise rule-based
    try {
      // Check if Gemini is configured
      const { GoogleGenerativeAI } = require("google-generativeai");
      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey) {
        const genAI = new GoogleGenerativeAI({ apiKey });
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

        const systemPrompt = `You are Memorica's AI celebration assistant. Help the host manage their event using these capabilities:

1. Setup journey (3 steps): Couple & names → Optional custom ceremonies → Overall invitation and ceremony cards
2. Guest management: Add guests, RSVP, conflicts, groups, filters
3. WhatsApp invitations: Consent-gated sends, duplicate prevention
4. Budget, bookings, close-family rooms, social/photos and live updates are hidden for now. Do not suggest them.
5. Mood is automatic; invitation messages are not editable or required.
6. Overall invitation card is mandatory. Each ceremony can inherit it or use its own card.
7. Guests open on Remaining; invited guests await replies in RSVP pending. RSVP reminder sending is not available yet.
8. Role-based access: Owner/Co-Admin/Close Family/Guest permissions
9. PII protection: Never display full emails/phones/trackens
10. Indian formatting: +91 numbers, ₹1,50,000 style

Current event state:
- Event: ${wedding.eventType} - ${wedding.eventTitle}
- Mood: ${wedding.moodTheme}
- Venue: ${wedding.venue}
- Date: ${wedding.date} - ${wedding.endDate || "single day"}
- Setup: groom="${wedding.setup.groomName}", bride="${wedding.setup.brideName}", ${wedding.setup.subEvents.length} subEvents, mode=${wedding.setup.invitationMode}
- Guests: ${guests.length} total, ${guests.filter((g) => g.invitationStatus !== "not_shared").length} invited, ${guests.filter((g) => g.rsvpStatus === "yes").length} attending
- Role: ${access.detailedRole}
- Missing: ${missingEventDetails(wedding).join(", ")}

User said: "${message}"

Respond naturally. Ground your response in the current state. Provide specific guidance or take action. Keep under 30 words for step guidance. 40-50 words for complex flows. Never ask for or store PII. Phone: last 4 digits only. INR: ₹ format. Be warm and conversational.

Return JSON with: "text" (your response), "type" ("guidance"|"status"|"action"), and optional "action" with "type" and "details" for specific API calls.

IMPORTANT: All write operations must be grounded in verified RBAC. Never suggest actions the user cannot perform based on their role.`;

        const prompt = `${systemPrompt}\n\nProvide guidance based on the user's message and current event state.`;

        const result = await model!.generateContent({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          safetySettings: [
            { category: 1, threshold: "BLOCK_MEDIUM_AND_ABOVE" },
            { category: 2, threshold: "BLOCK_MEDIUM_AND_ABOVE" },
            { category: 3, threshold: "BLOCK_MEDIUM_AND_ABOVE" },
            { category: 4, threshold: "BLOCK_MEDIUM_AND_ABOVE" },
          ],
          generationConfig: {
            maxOutputTokens: 500,
            temperature: 0.7,
          },
        });

        const response = result.response.text();

        // Parse Gemini response for action guidance
        try {
          const parsed = JSON.parse(response);
          if (parsed.text && parsed.type) {
            return {
              text: parsed.text,
              type: parsed.type,
              ...(parsed.action && { action: parsed.action }),
            };
          }
        } catch {
          // Fall through to rule-based
        }

        // Fallback: use Gemini text but mark as guidance
        return { text: response, type: "guidance" };
      }
    } catch {
      // Gemini not available - use rule-based
    }

    // Rule-based fallback
    return ruleBasedGuidance(message, state);
  } catch (err) {
    console.error("MCP guidance error:", err);
    return ruleBasedGuidance(message, {
      eventType: "Wedding",
      moodTheme: "emerald",
      eventTitle: "Celebration",
      date: new Date().toISOString().slice(0, 10),
      endDate: undefined,
      venue: "",
      setup: {
        groomName: "",
        brideName: "",
        invitationMode: "universal",
        subEvents: [],
        partnerOneMother: "",
        partnerOneFather: "",
        partnerTwoMother: "",
        partnerTwoFather: "",
        coupleHashtag: "",
        otherHashtags: "",
        card: null,
        photos: [],
      },
      guests: [],
      role: "none",
      isOwner: false,
      canManage: false,
      canManageRoles: false,
      canAccessFinances: false,
      canAccessFamily: false,
      canAccessSocial: false,
      canViewUpdates: false,
      missingEssentials: ["Event date range", "Venue", "Groom's name", "Bride's name", "Overall invitation card"],
      invitedCount: 0,
      attendingCount: 0,
      remainingCount: 0,
      conflictCount: 0,
    });
  }
}

/**
 * Executes an MCP action (API call for specific operations)
 */
export async function executeMcpAction(
  action: {
    type: "add_guest" | "update_setup" | "send_whatsapp" | "resolve_conflict" | "budget_item" | "family_poll" | "family_task" | "social_post" | "rsvp" | "delete_wedding";
    payload: Record<string, unknown>;
  },
  weddingId: string,
  userId: string
): Promise<{ success: boolean; data?: unknown; error?: string }> {
  // RBAC check
  const access = await getWeddingAccess(weddingId, userId);
  if (!access.wedding) {
    return { success: false, error: "Wedding not found or access denied" };
  }

  const role = access.detailedRole;
  const canRole =
    role === "owner" ||
    (role === "co_admin" && ["add_guest", "update_setup", "send_whatsapp", "resolve_conflict", "budget_item", "family_poll", "family_task", "social_post"].includes(action.type)) ||
    (role === "close_family" && ["family_poll", "family_task", "social_post"].includes(action.type)) ||
    (role === "guest" && action.type === "rsvp");

  if (!canRole && action.type !== "rsvp") {
    return { success: false, error: "Insufficient permissions for this action" };
  }

  try {
    switch (action.type) {
      case "add_guest": {
        const res = await fetch(`/api/weddings/${weddingId}/guests`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            source: "manual",
            candidates: [
              {
                name: action.payload.name,
                phone: action.payload.phone,
                email: action.payload.email,
                guestGroup: action.payload.guestGroup,
                partySize: action.payload.partySize,
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to add guest");
        return { success: true, data };
      }

      case "update_setup": {
        const res = await fetch(`/api/weddings/${weddingId}`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            setup: action.payload.setup,
            moodTheme: action.payload.moodTheme,
            description: action.payload.description,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to update wedding");
        return { success: true, data };
      }

      case "send_whatsapp": {
        // Consent-gated WhatsApp send
        const { guestId, invitationKey, consent } = action.payload;
        if (!consent) {
          return { success: false, error: "Host consent required for WhatsApp send" };
        }
        const res = await fetch(`/api/weddings/${weddingId}/whatsapp`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            guestId,
            invitationKey,
            consentConfirmed: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "WhatsApp send failed");
        return { success: true, data };
      }

      case "resolve_conflict": {
        const res = await fetch(`/api/weddings/${weddingId}/guests`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            action: "resolve_conflict",
            guestId: action.payload.guestId,
            resolution: action.payload.resolution,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to resolve conflict");
        return { success: true, data };
      }

      case "budget_item": {
        const method = action.payload.method;
        if (method !== "POST" && method !== "PATCH" && method !== "DELETE") {
          throw new Error("Invalid budget update method");
        }
        const res = await fetch(`/api/weddings/${weddingId}/budget`, {
          method,
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify(action.payload.budgetItem),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Budget update failed");
        return { success: true, data };
      }

      case "family_poll": {
        const res = await fetch(`/api/weddings/${weddingId}/family`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            kind: "poll",
            question: action.payload.question,
            category: action.payload.category,
            allowMultiple: action.payload.allowMultiple,
            isClosed: false,
            options: action.payload.options,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create poll");
        return { success: true, data };
      }

      case "family_task": {
        const res = await fetch(`/api/weddings/${weddingId}/family`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            kind: "task",
            title: action.payload.title,
            category: action.payload.category,
            status: "todo",
            dueDate: action.payload.dueDate,
            assigneeName: action.payload.assigneeName,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create task");
        return { success: true, data };
      }

      case "social_post": {
        const res = await fetch(`/api/weddings/${weddingId}/social`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            kind: action.payload.kind,
            content: action.payload.content,
            isPinned: action.payload.isPinned,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create post");
        return { success: true, data };
      }

      case "rsvp": {
        const res = await fetch(`/api/weddings/${weddingId}/guests`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(userId ? { "x-user-hint": userId } : {}),
          },
          body: JSON.stringify({
            action: "update_rsvp",
            guestId: action.payload.guestId,
            rsvpStatus: action.payload.rsvpStatus,
            rsvpNote: action.payload.note,
            partySize: action.payload.partySize,
            plannedArrival: action.payload.plannedArrival,
            plannedDeparture: action.payload.plannedDeparture,
            sharePlannedDates: action.payload.sharePlannedDates,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "RSVP update failed");
        return { success: true, data };
      }

      case "delete_wedding": {
        // Owner-only check
        if (role !== "owner") {
          return { success: false, error: "Only the event owner can delete this wedding" };
        }
        const res = await fetch(`/api/weddings/${weddingId}`, {
          method: "DELETE",
          credentials: "same-origin",
          headers: {
            ...(userId ? { "x-user-hint": userId } : {}),
          },
        });
        if (!res.ok) throw new Error("Failed to delete wedding");
        return { success: true, data: { deleted: true } };
      }

      default:
        return { success: false, error: `Unknown MCP action: ${action.type}` };
    }
  } catch (err) {
    console.error("MCP action error:", err);
    return { success: false, error: err instanceof Error ? err.message : "Action failed" };
  }
}