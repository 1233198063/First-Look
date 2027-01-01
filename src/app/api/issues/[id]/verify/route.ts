import type { NextRequest } from "next/server";
import { reverifyIssue } from "@/lib/agent/reverify";

export async function POST(_req: NextRequest, ctx: RouteContext<"/api/issues/[id]/verify">) {
  const { id } = await ctx.params;
  try {
    return Response.json(await reverifyIssue(id));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
