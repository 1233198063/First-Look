import type { NextRequest } from "next/server";
import { getDemoVersion, setDemoVersion } from "@/lib/demo";

export async function GET() {
  return Response.json({ version: getDemoVersion() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { version?: string };
  if (body.version !== "v1" && body.version !== "v2") return Response.json({ error: "version must be v1 or v2" }, { status: 400 });
  setDemoVersion(body.version);
  return Response.json({ version: body.version });
}
