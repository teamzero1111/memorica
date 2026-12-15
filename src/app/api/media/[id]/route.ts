import { NextRequest } from "next/server";
import { read } from "@/lib/routes/media/route";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, { params }: { params: { id: string } }) { return read(params.id, req); }
export async function HEAD(req: NextRequest, { params }: { params: { id: string } }) { return read(params.id, req, true); }
