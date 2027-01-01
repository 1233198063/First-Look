"use client";

import { ArrowDown, ArrowLeft, Check, ChevronDown, Flag, Keyboard, MousePointerClick, Play, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { CATEGORY_META, type Capture, type RunSummary, type TaskResult, type TaskStep } from "@/lib/types";
import { CATEGORY_ICON, fileUrl, ScoreRing } from "./ui";

const STEP_ICON: Record<TaskStep["action"], typeof Play> = {
  open: Play,
  click: MousePointerClick,
  scroll: ArrowDown,
  type: Keyboard,
  back: ArrowLeft,
  finish: Flag,
};

function stepLabel(s: TaskStep): string {
  switch (s.action) {
    case "open":
      return "Opened start page";
    case "click":
      return `Clicked “${s.target}”`;
    case "scroll":
      return `Scrolled ${s.target}`;
    case "type":
      return `Typed ${s.target}`;
    case "back":
      return "Went back";
    case "finish":
      return s.target ?? "Finished";
  }
}

const shortUrl = (u: string) => {
  try {
    const x = new URL(u);
    return x.pathname + x.hash || "/";
  } catch {
    return u;
  }
};

export function TasksPanel({ tasks, onPreview }: { tasks: TaskResult[]; onPreview: (src: string, caption: string) => void }) {
  const [open, setOpen] = useState<string | null>(tasks[0]?.id ?? null);
  if (!tasks.length) return <p className="text-sm text-muted">No goal-based tasks have run yet.</p>;
  const passed = tasks.filter((t) => t.success).length;
  const avgActions = tasks.reduce((a, t) => a + t.actions, 0) / tasks.length;
  const failed = tasks.reduce((a, t) => a + t.failedInteractions, 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Metric label="Success rate" value={`${Math.round((passed / tasks.length) * 100)}%`} tone={passed === tasks.length ? "ok" : "high"} />
        <Metric label="Avg. actions" value={avgActions.toFixed(1)} />
        <Metric label="Failed interactions" value={String(failed)} tone={failed ? "high" : "ok"} />
      </div>
      <p className="text-[11px] leading-relaxed text-muted">
        Results reflect how an automated agent ({tasks[0].mode === "claude" ? "Claude" : "keyword heuristic"}) navigates the site. Real user experience still needs testing with people.
      </p>
      {tasks.map((t) => {
        const isOpen = open === t.id;
        return (
          <div key={t.id} className="overflow-hidden rounded-xl border border-line bg-panel">
            <button onClick={() => setOpen(isOpen ? null : t.id)} className="flex w-full items-start gap-2.5 p-3 text-left">
              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${t.success ? "bg-ok" : "bg-high"} text-white`}>
                {t.success ? <Check size={13} /> : <X size={13} />}
              </span>
              <span className="flex-1">
                <span className="block text-sm font-medium leading-snug">{t.goal}</span>
                <span className="mt-0.5 block text-xs text-muted">
                  {t.device} · {t.actions} actions · {(t.durationMs / 1000).toFixed(1)}s · {t.failedInteractions} failed
                </span>
              </span>
              <ChevronDown size={16} className={`mt-0.5 text-muted transition ${isOpen ? "rotate-180" : ""}`} />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
                  <div className="border-t border-line px-3 pb-3 pt-2.5">
                    <p className={`text-sm ${t.success ? "text-ok" : "text-high"}`}>{t.verdict}</p>
                    <h5 className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Navigation path</h5>
                    <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[11px]">
                      {t.path.map((p, i) => (
                        <span key={i} className="flex items-center gap-1">
                          {i > 0 && <span className="text-muted">→</span>}
                          <span className="rounded bg-panel-2 px-1.5 py-0.5">{shortUrl(p)}</span>
                        </span>
                      ))}
                    </div>
                    <h5 className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Action history</h5>
                    <ol className="mt-1 space-y-1.5">
                      {t.steps.map((s) => {
                        const Icon = STEP_ICON[s.action];
                        return (
                          <li key={s.index} className="flex items-start gap-2">
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${s.ok ? "bg-panel-2 text-fg" : "bg-[color-mix(in_srgb,var(--high)_15%,transparent)] text-high"}`}>
                              <Icon size={12} />
                            </span>
                            <span className="min-w-0 flex-1 text-sm">
                              <span className={s.ok ? "" : "text-high"}>
                                {stepLabel(s)} {s.ok ? "✓" : "✗"}
                              </span>
                              {s.error && <span className="block text-xs text-high">{s.error}</span>}
                              {s.action !== "open" && <span className="block text-xs text-muted">{s.reason}</span>}
                            </span>
                            {s.screenshot && (
                              <button
                                onClick={() => onPreview(fileUrl(s.screenshot!), `Step ${s.index}: ${stepLabel(s)} — ${shortUrl(s.url)}`)}
                                className="shrink-0 overflow-hidden rounded border border-line hover:border-accent"
                                title="View what the agent saw"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={fileUrl(s.screenshot)} alt={`Agent view before step ${s.index}`} className="h-9 w-14 object-cover object-top" />
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: "ok" | "high" }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-2.5">
      <div className={`text-lg font-semibold ${tone === "ok" ? "text-ok" : tone === "high" ? "text-high" : ""}`}>{value}</div>
      <div className="text-[11px] leading-tight text-muted">{label}</div>
    </div>
  );
}

export function SummaryPanel({ summary, capture }: { summary?: RunSummary; capture?: Capture }) {
  if (!summary) return <p className="text-sm text-muted">The summary appears once the review finishes.</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed">{summary.headline}</p>
      <ul className="space-y-2">
        {summary.dimensions.map((d) => {
          const Icon = CATEGORY_ICON[d.category];
          return (
            <li key={d.category} className="flex gap-3 rounded-xl border border-line bg-panel p-3">
              <ScoreRing score={d.score} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <Icon size={14} /> {CATEGORY_META[d.category].label}
                </div>
                <div className="text-xs italic text-muted">{CATEGORY_META[d.category].question}</div>
                <p className="mt-1 text-sm leading-snug">{d.answer}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {capture?.attention && (
        <div className="rounded-xl border border-line bg-panel p-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Predicted Attention · first screen</h4>
          <ol className="mt-1.5 space-y-1 text-sm">
            {capture.attention.regions.slice(0, 5).map((r) => (
              <li key={r.rank} className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-white">{r.rank}</span>
                <span className="flex-1 truncate">{r.label}</span>
                <span className="font-mono text-xs text-muted">{(r.share * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[11px] text-muted">
            Attention above the fold: {(capture.attention.aboveFoldShare * 100).toFixed(0)}% · clutter {(capture.attention.clutter * 100).toFixed(0)}%. Predicted by a saliency model — not eye-tracking data.
          </p>
        </div>
      )}
      {summary.focus.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Review plan focus</h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-muted">
            {summary.focus.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[11px] text-muted">Summary written by {summary.generatedBy === "claude" ? "Claude" : "FirstLook's measured heuristics (add an API key for Claude's analysis)"}.</p>
    </div>
  );
}
