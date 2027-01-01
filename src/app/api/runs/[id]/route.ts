import type { NextRequest } from "next/server";
import { captures, issues, pages, runs, tasks } from "@/lib/db";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/runs/[id]">) {
  const { id } = await ctx.params;
  const run = runs.get(id);
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  const history = runs.history(run.input).map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    status: r.status,
    issueCount: issues.list(r.id).length,
  }));
  return Response.json({
    run,
    pages: pages.list(id),
    captures: captures.list(id),
    issues: issues.list(id),
    tasks: tasks.list(id),
    history,
  });
}
