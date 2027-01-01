import AxeBuilder from "@axe-core/playwright";
import type { Page } from "playwright";
import type { Device, Issue, Severity } from "../../types";
import { RESOLVE_SELECTORS_SCRIPT } from "../inpage";
import { makeIssue, target } from "./util";

const IMPACT: Record<string, Severity> = { critical: "high", serious: "high", moderate: "medium", minor: "low" };

interface Resolved {
  sel: string;
  label: string;
  box: { x: number; y: number; w: number; h: number };
}

export async function accessibilityChecks(runId: string, pageKey: string, device: Device, page: Page): Promise<Issue[]> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .disableRules(["region"])
    .analyze();

  const out: Issue[] = [];
  for (const v of result.violations) {
    const nodes = v.nodes.slice(0, 12);
    const selectors = nodes.map((n) => String(n.target[n.target.length - 1]));
    const resolved = (await page.evaluate(RESOLVE_SELECTORS_SCRIPT(selectors))) as (Resolved | null)[];
    const evidence: string[] = [`axe-core rule: ${v.id}`, `Affected elements: ${v.nodes.length}`];
    const cssFor = (i: number): Record<string, string> | undefined => {
      const data = nodes[i]?.any?.[0]?.data as Record<string, unknown> | undefined;
      if (!data || typeof data !== "object") return undefined;
      if ("contrastRatio" in data) {
        return {
          color: String(data.fgColor),
          "background-color": String(data.bgColor),
          "contrast-ratio": `${data.contrastRatio}:1`,
          "expected-ratio": String(data.expectedContrastRatio ?? ""),
          "font-size": String(data.fontSize ?? ""),
        };
      }
      return undefined;
    };
    const first = cssFor(0);
    if (first?.["contrast-ratio"]) evidence.push(`Contrast ${first["contrast-ratio"]} (needs ${first["expected-ratio"]}) · ${first.color} on ${first["background-color"]}`);
    const summary = nodes[0]?.failureSummary?.replace(/^Fix (any|all) of the following:\s*/i, "").split("\n").map((s) => s.trim()).filter(Boolean)[0];

    out.push(
      makeIssue(runId, {
        pageKey,
        category: "accessibility",
        rule: `axe/${v.id}`,
        severity: IMPACT[v.impact ?? "moderate"] ?? "medium",
        confidence: "verified",
        title: v.help.endsWith(".") ? v.help : `${v.help}.`,
        description: `${v.description} (${v.tags.filter((t) => /^wcag\d/.test(t)).join(", ") || "best practice"})`,
        suggestion: `${summary ? summary.charAt(0).toUpperCase() + summary.slice(1) + ". " : ""}See ${v.helpUrl}`,
        evidence,
        devices: [device],
        targets: nodes.map((n, i) => {
          const r = resolved[i];
          return target(selectors[i], r?.label ?? selectors[i], device, r?.box, cssFor(i));
        }),
      }),
    );
  }
  return out;
}
