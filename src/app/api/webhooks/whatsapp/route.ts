import { NextRequest, NextResponse } from "next/server";
import { applyDeliveryReports, deliveryReportingConfig, sameToken, validDeliverySignature } from "@/lib/whatsapp-delivery";
import { receiveContactTestMessages } from "@/lib/whatsapp-contact-test";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const maxBytes = 1024 * 1024;

export async function GET(req: NextRequest) {
  const config = deliveryReportingConfig();
  if (!config.configured) return NextResponse.json({error:"Delivery reporting is not configured."},{status:503,headers});
  const query = req.nextUrl.searchParams;
  const challenge = query.get("hub.challenge");
  if (query.get("hub.mode") !== "subscribe" || !sameToken(query.get("hub.verify_token") || "",config.verifyToken) || !challenge || !/^\d{1,100}$/.test(challenge)) {
    return NextResponse.json({error:"Webhook verification failed."},{status:403,headers});
  }
  return new NextResponse(challenge,{status:200,headers:{...headers,"Content-Type":"text/plain"}});
}

export async function POST(req: NextRequest) {
  const config = deliveryReportingConfig();
  if (!config.configured) return NextResponse.json({error:"Delivery reporting is not configured."},{status:503,headers});
  const reader = req.body?.getReader();
  if (!reader) return NextResponse.json({error:"Missing notification body."},{status:400,headers});
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return NextResponse.json({error:"Notification too large."},{status:413,headers}); }
      chunks.push(value);
    }
  } catch { return NextResponse.json({error:"Invalid notification body."},{status:400,headers}); }
  const raw = Buffer.concat(chunks);
  if (!validDeliverySignature(raw,req.headers.get("x-hub-signature-256") || "",config.appSecret)) {
    return NextResponse.json({error:"Invalid notification signature."},{status:401,headers});
  }
  let payload: unknown;
  try { payload = JSON.parse(raw.toString("utf8")); }
  catch { return NextResponse.json({error:"Invalid notification JSON."},{status:400,headers}); }
  try {
    await applyDeliveryReports(payload);
    await receiveContactTestMessages(payload);
  }
  catch { return NextResponse.json({error:"Delivery reporting is temporarily unavailable."},{status:503,headers}); }
  return NextResponse.json({received:true},{headers});
}
