import type { Issue, TaskResult } from "./types";

export interface IssueDiff {
  resolved: Issue[];
  persisting: { before: Issue; after: Issue }[];
  introduced: Issue[];
}

export function diffIssues(before: Issue[], after: Issue[]): IssueDiff {
  const afterByFp = new Map<string, Issue>();
  for (const i of after) afterByFp.set(i.fingerprint, i);
  const beforeFps = new Set(before.map((i) => i.fingerprint));

  const resolved: Issue[] = [];
  const persisting: { before: Issue; after: Issue }[] = [];
  for (const b of before) {
    const a = afterByFp.get(b.fingerprint);
    if (a) persisting.push({ before: b, after: a });
    else resolved.push(b);
  }
  const introduced = after.filter((a) => !beforeFps.has(a.fingerprint));
  return { resolved, persisting, introduced };
}

export interface TaskDiff {
  goal: string;
  before?: TaskResult;
  after?: TaskResult;
  change: "fixed" | "regressed" | "still-passing" | "still-failing" | "new" | "removed";
}

const normGoal = (g: string) => g.trim().toLowerCase().replace(/\s+/g, " ");

export function diffTasks(before: TaskResult[], after: TaskResult[]): TaskDiff[] {
  const out: TaskDiff[] = [];
  const afterMap = new Map(after.map((t) => [normGoal(t.goal) + "|" + t.device, t]));
  const seen = new Set<string>();
  for (const b of before) {
    const key = normGoal(b.goal) + "|" + b.device;
    const a = afterMap.get(key);
    seen.add(key);
    if (!a) out.push({ goal: b.goal, before: b, change: "removed" });
    else if (b.success && a.success) out.push({ goal: b.goal, before: b, after: a, change: "still-passing" });
    else if (!b.success && a.success) out.push({ goal: b.goal, before: b, after: a, change: "fixed" });
    else if (b.success && !a.success) out.push({ goal: b.goal, before: b, after: a, change: "regressed" });
    else out.push({ goal: b.goal, before: b, after: a, change: "still-failing" });
  }
  for (const a of after) {
    if (!seen.has(normGoal(a.goal) + "|" + a.device)) out.push({ goal: a.goal, after: a, change: "new" });
  }
  return out;
}
