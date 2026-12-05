import { getWeddingAccess } from "@/lib/db";
import { getMcpGuidance, executeMcpAction } from "@/lib/mcp";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    const { weddingId, message, userId, action } = await req.json();

    if (!weddingId || !message) {
      return new Response(JSON.stringify({ error: "weddingId and message required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Validate access
    const access = await getWeddingAccess(weddingId, userId ?? null);
    if (!access.wedding) {
      return new Response(JSON.stringify({ error: "Wedding not found or access denied" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    // If action is specified, execute it directly
    if (action) {
      const result = await executeMcpAction(action, weddingId, userId ?? "");
      return new Response(JSON.stringify(result), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // Otherwise, get MCP guidance (Gemini or rule-based)
    const guidance = await getMcpGuidance(message, weddingId, userId ?? "");

    return new Response(JSON.stringify(guidance), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("MCP API error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}