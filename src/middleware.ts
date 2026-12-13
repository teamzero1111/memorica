import { NextResponse } from "next/server";

// The private schedule trigger invokes the function directly, not through HTTP
// routing. Block its web path explicitly, including the framework fallback.
export function middleware() {
  return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/api/internal/whatsapp-retries/:path*"] };
