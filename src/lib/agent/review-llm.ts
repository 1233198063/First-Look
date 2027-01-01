import sharp from "sharp";
import { z } from "zod";
import { CATEGORIES, CATEGORY_META, type AttentionRegion, type Category, type Device, type Issue, type ReviewInput, type RunSummary, type Severity, type TaskResult } from "../types";
import { makeIssue, target } from "./checks/util";
import type { DomSnapshot } from "./inpage";
import { imageBlock, structured, textBlock } from "./llm";

// ---------- Plan ----------

const PlanSchema = z.object({
  focus: z.array(z.string()).describe("3-5 short, audience-specific things this review should pay most attention to"),
  tasks: z.array(z.string()).describe("1-3 concrete goal-based tasks a visitor from the target audience would try, phrased as instructions"),
});

export async function planWithClaude(input: ReviewInput): Promise<z.infer<typeof PlanSchema>> {
  return structured({
    system:
      "You are FirstLook, an AI design reviewer combining a UX designer, a QA engineer and a frontend engineer. Plan a review of a website for a specific audience and goal. Tasks must be completable by clicking through the site (no logins, no form submissions with personal data) and should end on a verifiable page (e.g. a repository, a live demo, a contact page).",
    effort: "low",
    maxTokens: 4000,
    schema: PlanSchema,
    content: [
      textBlock(
        `Website: ${input.url}\nTarget audience: ${input.audience}\nPrimary goal: ${input.goal}\nDevices: ${input.devices.join(", ")}\n${input.tasks.length ? `The user already supplied these tasks (keep them, you may return them unchanged):\n${input.tasks.join("\n")}` : "The user supplied no tasks; propose them."}`,
      ),
    ],
  });
}

export function planHeuristic(input: ReviewInput): z.infer<typeof PlanSchema> {
  const g = input.goal.toLowerCase();
  const tasks: string[] = [];
  if (/project|work|portfolio/.test(g)) {
    tasks.push("Find the developer's featured project and open its live demo.");
    tasks.push("Find the developer's most relevant project and open its GitHub repository.");
  }
  if (/background|about|experience|resume|cv/.test(g)) tasks.push("Find the developer's résumé or work experience.");
  if (/contact|hire|reach/.test(g)) tasks.push("Find a way to contact the developer.");
  if (!tasks.length) tasks.push(`On this site: ${input.goal}`);
  return {
    focus: [
      `Can ${input.audience.toLowerCase()} tell who this is and what they do within 5 seconds?`,
      "Is the path to the primary goal visible above the fold on every device?",
      "Do layouts hold up at 390px without horizontal scrolling?",
      "Are there WCAG A/AA barriers (contrast, names, alt text)?",
    ],
    tasks: tasks.slice(0, 3),
  };
}

// ---------- Vision review of the first screen ----------

const VisionSchema = z.object({
  first_noticed: z.array(z.string()).describe("What a visitor will most likely notice first, second and third"),
  observations: z.array(
    z.object({
      category: z.enum(["visual-hierarchy", "usability", "consistency", "accessibility"]),
      severity: z.enum(["high", "medium", "low"]),
      title: z.string().describe("One sentence, specific to this page"),
      description: z.string(),
      suggestion: z.string(),
      element_ids: z.array(z.number().int()).describe("Ids from the element list that this observation is about"),
    }),
  ),
});

export async function visionReview(opts: {
  runId: string;
  pageKey: string;
  device: Device;
  input: ReviewInput;
  screenshot: Buffer;
  heatmap: Buffer;
  snapshot: DomSnapshot;
  regions: AttentionRegion[];
  measuredTitles: string[];
}): Promise<{ issues: Issue[]; firstNoticed: string[] }> {
  const { snapshot } = opts;
  const vw = Math.max(snapshot.viewport.width, 1);
  const vh = snapshot.viewport.height;
  const meta = await sharp(opts.screenshot).metadata();
  const cropH = Math.min(meta.height ?? vh, vh);
  const cropW = Math.min(meta.width ?? vw, vw);
  const crop = await sharp(opts.screenshot).extract({ left: 0, top: 0, width: cropW, height: cropH }).toBuffer();
  const viewJpeg = await sharp(crop).resize({ width: Math.min(1280, cropW) }).jpeg({ quality: 75 }).toBuffer();

  const hmMeta = await sharp(opts.heatmap).metadata();
  const scale = (meta.width ?? vw) / (hmMeta.width ?? 1);
  const hmCrop = await sharp(opts.heatmap)
    .extract({ left: 0, top: 0, width: hmMeta.width ?? 1, height: Math.max(1, Math.min(hmMeta.height ?? 1, Math.round(cropH / scale))) })
    .resize(cropW, cropH, { fit: "fill" })
    .png()
    .toBuffer();
  const overlayJpeg = await sharp(crop).composite([{ input: hmCrop }]).resize({ width: Math.min(1280, cropW) }).jpeg({ quality: 70 }).toBuffer();

  const candidates = snapshot.elements
    .filter((e) => e.box.y < vh * 1.2 && (e.heading || e.img || e.interactive || e.text.length > 2) && e.box.w >= 12 && e.box.h >= 10)
    .slice(0, 70);
  const list = candidates
    .map((e) => `[${e.i}] ${e.label} “${(e.name || e.text).slice(0, 60)}” at (${e.box.x},${e.box.y}) ${e.box.w}×${e.box.h}, ${e.fs}px ${e.fw} ${e.color}`)
    .join("\n");

  const res = await structured({
    system:
      "You are FirstLook, an expert UX/visual designer reviewing a website screenshot for a specific audience. Be concrete and evidence-based: reference visible elements, sizes and colours. Do not restate problems that are already in the measured-issues list. Return at most 5 observations, only ones that would genuinely change what this audience experiences.",
    effort: "medium",
    maxTokens: 8000,
    schema: VisionSchema,
    content: [
      textBlock(
        `Audience: ${opts.input.audience}\nGoal: ${opts.input.goal}\nDevice: ${opts.device} (${vw}×${vh})\n\nPredicted attention ranking (saliency model, not eye tracking):\n${opts.regions.map((r) => `#${r.rank} ${r.label} — ${(r.share * 100).toFixed(1)}%`).join("\n") || "(none)"}\n\nAlready-measured issues (don't repeat):\n${opts.measuredTitles.slice(0, 30).join("\n") || "(none)"}\n\nElements in the first screen:\n${list}`,
      ),
      textBlock("Screenshot of the first screen:"),
      imageBlock(viewJpeg),
      textBlock("Same screen with the Predicted Attention Map overlaid (red = highest predicted attention):"),
      imageBlock(overlayJpeg),
    ],
  });

  const byIndex = new Map(snapshot.elements.map((e) => [e.i, e]));
  const issues = res.observations.slice(0, 5).map((o, idx) =>
    makeIssue(opts.runId, {
      pageKey: opts.pageKey,
      category: o.category,
      rule: "claude/vision",
      severity: o.severity,
      confidence: "ai-observation",
      title: o.title,
      description: o.description,
      suggestion: o.suggestion,
      evidence: [`Claude vision review of the ${opts.device} first screen`],
      devices: [opts.device],
      targets: o.element_ids
        .map((id) => byIndex.get(id))
        .filter((e) => !!e)
        .slice(0, 4)
        .map((e) => target(e.sel, e.label, opts.device, e.box)),
      fingerprintExtra: `${o.category}-${idx}`,
    }),
  );
  return { issues, firstNoticed: res.first_noticed.slice(0, 3) };
}

// ---------- Verify & summarise ----------

const SEV_WEIGHT: Record<Severity, number> = { high: 16, medium: 7, low: 2.5 };

export function dimensionScores(list: Issue[]): Record<Category, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 100])) as Record<Category, number>;
  for (const i of list) out[i.category] -= SEV_WEIGHT[i.severity] * (i.confidence === "verified" ? 1 : 0.6);
  for (const c of CATEGORIES) out[c] = Math.max(5, Math.round(out[c]));
  return out;
}

const SummarySchema = z.object({
  headline: z.string().describe("One or two sentences: the overall verdict for this audience"),
  answers: z.array(z.object({ category: z.enum(CATEGORIES), answer: z.string().describe("2-3 sentence answer to the dimension's core question") })),
  severity_changes: z.array(z.object({ issue_id: z.string(), severity: z.enum(["high", "medium", "low"]), reason: z.string() })),
  duplicate_issue_ids: z.array(z.string()).describe("AI observations that duplicate a measured issue and should be dropped"),
});

export async function summarizeWithClaude(input: ReviewInput, list: Issue[], taskResults: TaskResult[], firstNoticed: string[]) {
  const compact = list.map((i) => `${i.id} | ${i.category} | ${i.severity} | ${i.confidence} | ${i.devices.join("/")} | ${i.title}`).join("\n");
  const tasks = taskResults.map((t) => `${t.success ? "PASS" : "FAIL"} (${t.device}, ${t.actions} actions): ${t.goal} — ${t.verdict}`).join("\n");
  return structured({
    system:
      "You are FirstLook's lead reviewer. Verify and consolidate a design review: adjust severities only where the audience impact clearly differs from the default (verified issues are measurements and must not be dropped), mark AI observations that duplicate measured issues, and answer each dimension's core question for this audience in plain language.",
    effort: "medium",
    maxTokens: 8000,
    schema: SummarySchema,
    content: [
      textBlock(
        `Website: ${input.url}\nAudience: ${input.audience}\nGoal: ${input.goal}\n\nDimension questions:\n${CATEGORIES.map((c) => `${c}: ${CATEGORY_META[c].question}`).join("\n")}\n\nPredicted first-noticed elements: ${firstNoticed.join("; ") || "n/a"}\n\nGoal-based task results:\n${tasks || "none"}\n\nIssues (id | category | severity | confidence | devices | title):\n${compact || "none"}`,
      ),
    ],
  });
}

export function applySummary(list: Issue[], s: z.infer<typeof SummarySchema>): Issue[] {
  const drop = new Set(s.duplicate_issue_ids);
  const byId = new Map(s.severity_changes.map((c) => [c.issue_id, c]));
  return list
    .filter((i) => !(drop.has(i.id) && i.confidence === "ai-observation"))
    .map((i) => {
      const change = byId.get(i.id);
      return change ? { ...i, severity: change.severity, evidence: [...i.evidence, `Severity adjusted by reviewer: ${change.reason}`] } : i;
    });
}

export function buildSummary(
  list: Issue[],
  taskResults: TaskResult[],
  focus: string[],
  claude?: { headline: string; answers: { category: Category; answer: string }[] },
): RunSummary {
  const scores = dimensionScores(list);
  const heuristicAnswer = (c: Category): string => {
    const mine = list.filter((i) => i.category === c);
    const high = mine.filter((i) => i.severity === "high").length;
    if (c === "usability" && taskResults.length) {
      const passed = taskResults.filter((t) => t.success).length;
      const fail = taskResults.find((t) => !t.success);
      return `${passed} of ${taskResults.length} goal-based tasks succeeded.${fail ? ` Blocked on: “${fail.goal}” — ${fail.verdict}` : ""}${mine.length ? ` ${mine.length} usability issue(s) found.` : ""}`;
    }
    if (!mine.length) return "No issues detected by the automated checks.";
    return `${mine.length} issue${mine.length > 1 ? "s" : ""}${high ? ` (${high} high severity)` : ""}. Most important: ${[...mine].sort((a, b) => SEV_WEIGHT[b.severity] - SEV_WEIGHT[a.severity])[0].title}`;
  };
  const answers = new Map(claude?.answers.map((a) => [a.category, a.answer]));
  const highs = list.filter((i) => i.severity === "high").length;
  const passed = taskResults.filter((t) => t.success).length;
  return {
    headline:
      claude?.headline ??
      `${list.length} issues found (${highs} high severity). ${taskResults.length ? `${passed}/${taskResults.length} goal-based tasks completed.` : ""}`.trim(),
    dimensions: CATEGORIES.map((c) => ({ category: c, score: scores[c], answer: answers.get(c) ?? heuristicAnswer(c) })),
    focus,
    generatedBy: claude ? "claude" : "heuristic",
  };
}
