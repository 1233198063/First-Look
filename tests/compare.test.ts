import { describe, expect, it } from "vitest";
import { diffIssues, diffTasks } from "@/lib/compare";
import { issueFingerprint, normalizeSelector } from "@/lib/fingerprint";
import type { Issue, TaskResult } from "@/lib/types";

const issue = (fp: string): Issue => ({
  id: fp, runId: "r", pageKey: "home", category: "responsive", severity: "high", confidence: "verified", rule: "x", fingerprint: fp,
  title: fp, description: "", suggestion: "", evidence: [], devices: ["mobile"], targets: [],
});
const task = (goal: string, success: boolean): TaskResult => ({
  id: goal, runId: "r", goal, device: "desktop", success, verdict: "", steps: [], actions: 1, failedInteractions: 0, durationMs: 1, path: [], mode: "heuristic",
});

describe("before / after diff", () => {
  it("splits issues into resolved, persisting and new", () => {
    const d = diffIssues([issue("a"), issue("b")], [issue("b"), issue("c")]);
    expect(d.resolved.map((i) => i.id)).toEqual(["a"]);
    expect(d.persisting.map((p) => p.after.id)).toEqual(["b"]);
    expect(d.introduced.map((i) => i.id)).toEqual(["c"]);
  });

  it("classifies task outcome changes", () => {
    const d = diffTasks([task("Open demo", false), task("Open repo", true)], [task("open  demo", true), task("Open repo", false), task("Contact", true)]);
    expect(d.map((t) => t.change)).toEqual(["fixed", "regressed", "new"]);
  });

  it("fingerprints ignore nth-child indexes and hashed classes", () => {
    expect(normalizeSelector("main > div.card_a1b2c3:nth-of-type(2) > h3")).toBe("main>div>h3");
    expect(issueFingerprint({ category: "responsive", rule: "r", pageKey: "home", selector: "div:nth-child(3)" })).toBe(
      issueFingerprint({ category: "responsive", rule: "r", pageKey: "home", selector: "div:nth-child(5)" }),
    );
  });
});
