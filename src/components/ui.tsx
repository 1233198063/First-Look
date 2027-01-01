import { Accessibility, Eye, LayoutGrid, MousePointerClick, MonitorSmartphone, Palette, type LucideIcon } from "lucide-react";
import type { Capture, Category, Confidence, Issue, PageRecord, Run, Severity, TaskResult } from "@/lib/types";

export interface RunBundle {
  run: Run;
  pages: PageRecord[];
  captures: Capture[];
  issues: Issue[];
  tasks: TaskResult[];
  history: { id: string; createdAt: string; status: string; issueCount: number }[];
}

export const fileUrl = (rel: string) => `/api/files/${rel}`;

export const CATEGORY_ICON: Record<Category, LucideIcon> = {
  "visual-hierarchy": Eye,
  usability: MousePointerClick,
  responsive: MonitorSmartphone,
  accessibility: Accessibility,
  consistency: Palette,
};
export const AllIcon = LayoutGrid;

export const SEVERITY_COLOR: Record<Severity, string> = { high: "var(--high)", medium: "var(--medium)", low: "var(--low)" };
const SEVERITY_DOT: Record<Severity, string> = { high: "🔴", medium: "🟠", low: "🟡" };
const SEV_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function sortIssues(list: Issue[]): Issue[] {
  return [...list].sort(
    (a, b) =>
      SEV_ORDER[a.severity] - SEV_ORDER[b.severity] ||
      (a.confidence === b.confidence ? 0 : a.confidence === "verified" ? -1 : 1) ||
      a.category.localeCompare(b.category),
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize"
      style={{ color: SEVERITY_COLOR[severity], background: `color-mix(in srgb, ${SEVERITY_COLOR[severity]} 14%, transparent)` }}
    >
      <span aria-hidden>{SEVERITY_DOT[severity]}</span>
      {severity}
    </span>
  );
}

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  return confidence === "verified" ? (
    <span className="rounded-full bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-ok">Verified</span>
  ) : (
    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">AI Observation</span>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
        <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="var(--accent)" />
        <circle cx="12" cy="12" r="5.2" fill="none" stroke="white" strokeWidth="2" />
        <circle cx="12" cy="12" r="1.8" fill="white" />
      </svg>
      FirstLook
    </span>
  );
}

export function ScoreRing({ score, size = 34 }: { score: number; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const color = score >= 85 ? "var(--ok)" : score >= 65 ? "var(--medium)" : "var(--high)";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Score ${score} of 100`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeDasharray={`${(score / 100) * c} ${c}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.32} fontWeight={600} fill="var(--fg)">
        {score}
      </text>
    </svg>
  );
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
