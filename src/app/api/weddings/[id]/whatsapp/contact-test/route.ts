import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { contactTestAccess } from "@/lib/whatsapp-contact-test-access";
import { contactTestReady, deleteContactTest, readContactTest, startContactTest } from "@/lib/whatsapp-contact-test";
import { validateIdentifier } from "@/lib/contact-validation";
import { googleRequestOrigin } from "@/lib/google-oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
type Context = { params: { id: string } };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });

export async function GET(_req: NextRequest, { params }: Context) {
  const access = await contactTestAccess(params.id);
  if (!access) return error("Sign in with this event’s owner account to open the iPhone test.", 403);
  if (!contactTestReady()) return error("The test receiver is not configured yet.", 503);
  try { return NextResponse.json({ test: await readContactTest(access.user.id, access.wedding.id) }, { headers }); }
  catch { return error("Could not check the test. Please try again.", 503); }
}

export async function POST(req: NextRequest, { params }: Context) {
  if (req.headers.get("origin") !== googleRequestOrigin(req)) return error("Open this test in Memorica first.", 403);
  const access = await contactTestAccess(params.id);
  if (!access) return error("Sign in with this event’s owner account to open the iPhone test.", 403);
  if (!contactTestReady()) return error("The test receiver is not configured yet.", 503);
  let phone: string;
  try {
    const raw = await req.text();
    if (raw.length > 512) return error("Enter only your WhatsApp number.", 400);
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || !("phone" in body) || typeof body.phone !== "string") return error("Enter your iPhone’s WhatsApp number.", 400);
    phone = validateIdentifier(body.phone, "phone");
  } catch { return error("Enter a valid WhatsApp number including the country code.", 400); }
  try {
    return NextResponse.json(await startContactTest(access.user.id, access.wedding.id, phone), { status: 201, headers });
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === "P2002") return error("A test is already active. Finish it, or wait for it to expire before starting again.", 409);
    return error("Could not start the test. Please try again.", 503);
  }
}

export async function DELETE(req: NextRequest, { params }: Context) {
  if (req.headers.get("origin") !== googleRequestOrigin(req)) return error("Open this test in Memorica first.", 403);
  const access = await contactTestAccess(params.id);
  if (!access) return error("Sign in with this event’s owner account to open the iPhone test.", 403);
  try {
    await deleteContactTest(access.user.id, access.wedding.id);
    return NextResponse.json({ deleted: true }, { headers });
  } catch { return error("Could not delete the test. Please try again.", 503); }
}
