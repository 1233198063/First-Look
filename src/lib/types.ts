import { z } from "zod";

export const DEVICES = ["desktop", "tablet", "mobile"] as const;
export const DeviceSchema = z.enum(DEVICES);
export type Device = z.infer<typeof DeviceSchema>;

export const CATEGORIES = [
  "visual-hierarchy",
  "usability",
  "responsive",
  "accessibility",
  "consistency",
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

export const CATEGORY_META: Record<Category, { label: string; question: string }> = {
  "visual-hierarchy": { label: "Visual Hierarchy", question: "What will users notice first?" },
  usability: { label: "Usability", question: "Can users complete their goal?" },
  responsive: { label: "Responsive Design", question: "Is the experience consistent across devices?" },
  accessibility: { label: "Accessibility", question: "Are there accessibility barriers?" },
  consistency: { label: "Design Consistency", question: "Are type, color and spacing unified?" },
};

export const SeveritySchema = z.enum(["high", "medium", "low"]);
export type Severity = z.infer<typeof SeveritySchema>;

/** verified = measured and reproducible; ai-observation = model / prediction based judgement */
export const ConfidenceSchema = z.enum(["verified", "ai-observation"]);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const ReviewInputSchema = z.object({
  url: z.string().url(),
  audience: z.string().trim().min(1).max(200).default("Technical Recruiters"),
  goal: z.string().trim().min(1).max(500).default("Understand my background and explore my projects."),
  devices: z.array(DeviceSchema).min(1).default(["desktop", "mobile"]),
  tasks: z.array(z.string().trim().min(1).max(400)).max(5).default([]),
  maxPages: z.number().int().min(1).max(5).default(3),
  baselineRunId: z.string().optional(),
  /** Set when reviewing a site on disk; `url` is then the loopback URL it is served at. */
  localPath: z.string().trim().max(1000).optional(),
});
export type ReviewInput = z.infer<typeof ReviewInputSchema>;

/** What the API accepts: a URL, or a local folder / .html file path. */
export const ReviewRequestSchema = ReviewInputSchema.extend({ url: z.string().trim().optional() }).refine((v) => !!v.url || !!v.localPath, {
  message: "Enter a website URL or a local folder path",
});

/** What to show users: the local path for on-disk sites, otherwise the URL. */
export const siteLabel = (input: { url: string; localPath?: string }) => input.localPath ?? input.url;

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IssueTarget {
  selector: string;
  /** Short human label such as `div.project-card` */
  label: string;
  boxes: Partial<Record<Device, BBox>>;
  css?: Record<string, string>;
}

export interface Verification {
  status: "present" | "resolved" | "unverifiable" | "error";
  at: string;
  detail: string;
}

export interface Issue {
  id: string;
  runId: string;
  pageKey: string;
  category: Category;
  severity: Severity;
  confidence: Confidence;
  /** Check that produced the issue, e.g. `responsive/overflow` or `axe/color-contrast` */
  rule: string;
  fingerprint: string;
  title: string;
  description: string;
  suggestion: string;
  evidence: string[];
  devices: Device[];
  targets: IssueTarget[];
  /** For task failures: the action history */
  actionHistory?: { label: string; ok: boolean }[];
  taskId?: string;
  verification?: Verification;
}

export type StepStatus = "pending" | "running" | "done" | "skipped" | "failed";

export interface PlanStep {
  id: string;
  label: string;
  status: StepStatus;
  detail?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface LogLine {
  at: string;
  message: string;
}

export interface DimensionSummary {
  category: Category;
  score: number;
  answer: string;
}

export interface RunSummary {
  headline: string;
  dimensions: DimensionSummary[];
  /** Agent-written plan rationale / focus areas */
  focus: string[];
  generatedBy: "claude" | "heuristic";
}

export type RunStatus = "queued" | "running" | "done" | "failed";

export interface Run {
  id: string;
  input: ReviewInput;
  status: RunStatus;
  createdAt: string;
  finishedAt?: string;
  plan: PlanStep[];
  log: LogLine[];
  summary?: RunSummary;
  error?: string;
  llm: boolean;
  model?: string;
}

export interface PageRecord {
  runId: string;
  key: string;
  url: string;
  title: string;
  order: number;
}

export interface AttentionRegion {
  rank: number;
  label: string;
  selector?: string;
  box: BBox;
  share: number;
}

export interface Capture {
  runId: string;
  pageKey: string;
  device: Device;
  viewport: { width: number; height: number };
  width: number;
  height: number;
  screenshot: string;
  attentionMap?: string;
  attention?: {
    regions: AttentionRegion[];
    clutter: number;
    aboveFoldShare: number;
  };
}

export interface TaskStep {
  index: number;
  action: "click" | "scroll" | "type" | "back" | "finish" | "open";
  target?: string;
  reason: string;
  ok: boolean;
  url: string;
  screenshot?: string;
  error?: string;
  at: number;
}

export interface TaskResult {
  id: string;
  runId: string;
  goal: string;
  device: Device;
  success: boolean;
  verdict: string;
  steps: TaskStep[];
  actions: number;
  failedInteractions: number;
  durationMs: number;
  path: string[];
  mode: "claude" | "heuristic";
}
