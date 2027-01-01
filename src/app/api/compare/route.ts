import type { NextRequest } from "next/server";
import { diffIssues, diffTasks } from "@/lib/compare";
import { captures, issues, pages, runs, tasks } from "@/lib/db";

export async function GET(req: NextRequest) {
  const beforeId = req.nextUrl.searchParams.get("before");
  const afterId = req.nextUrl.searchParams.get("after");
  const before = beforeId ? runs.get(beforeId) : undefined;
  const after = afterId ? runs.get(afterId) : undefined;
  if (!before || !after) return Response.json({ error: "Both runs are required" }, { status: 400 });
  const bundle = (id: string) => ({ pages: pages.list(id), captures: captures.list(id), issues: issues.list(id), tasks: tasks.list(id) });
  const b = bundle(before.id);
  const a = bundle(after.id);
  return Response.json({
    before: { run: before, ...b },
    after: { run: after, ...a },
    issues: diffIssues(b.issues, a.issues),
    tasks: diffTasks(b.tasks, a.tasks),
  });
}
