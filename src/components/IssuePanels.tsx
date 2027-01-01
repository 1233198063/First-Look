"use client";

import { Check, CircleAlert, CircleCheck, CircleHelp, Copy, Crosshair, Loader2, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { CATEGORY_META, type Device, type Issue } from "@/lib/types";
import { CATEGORY_ICON, ConfidenceBadge, SeverityBadge } from "./ui";

export function IssueCard({ issue, n, selected, onClick }: { issue: Issue; n: number; selected: boolean; onClick: () => void }) {
  const Icon = CATEGORY_ICON[issue.category];
  return (
    <button
      onClick={onClick}
      className={`w-full rounded-xl border p-3 text-left transition ${selected ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-muted"}`}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
        <span className="font-mono">{String(n).padStart(2, "0")}</span> — <Icon size={12} /> {CATEGORY_META[issue.category].label}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <SeverityBadge severity={issue.severity} />
        <ConfidenceBadge confidence={issue.confidence} />
        {issue.verification && <VerificationPill status={issue.verification.status} />}
      </div>
      <p className="mt-1.5 text-sm leading-snug">{issue.title}</p>
    </button>
  );
}

function VerificationPill({ status }: { status: NonNullable<Issue["verification"]>["status"] }) {
  const map = {
    present: { label: "Still present", cls: "text-high" },
    resolved: { label: "Resolved", cls: "text-ok" },
    unverifiable: { label: "Not measurable", cls: "text-muted" },
    error: { label: "Verify failed", cls: "text-medium" },
  } as const;
  return <span className={`text-[11px] font-semibold ${map[status].cls}`}>· {map[status].label}</span>;
}

export function IssueDetail({
  issue,
  n,
  device,
  onUpdated,
  onLocate,
}: {
  issue: Issue;
  n: number;
  device: Device;
  onUpdated: (i: Issue) => void;
  onLocate: () => void;
}) {
  const [verifying, setVerifying] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const Icon = CATEGORY_ICON[issue.category];
  const located = issue.targets.some((t) => t.boxes[device]);

  async function reverify() {
    setVerifying(true);
    try {
      const res = await fetch(`/api/issues/${issue.id}/verify`, { method: "POST" });
      const data = await res.json();
      if (res.ok) onUpdated(data);
    } finally {
      setVerifying(false);
    }
  }

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1200);
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted">
          <span className="font-mono">{String(n).padStart(2, "0")}</span> — <Icon size={13} /> {CATEGORY_META[issue.category].label}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <SeverityBadge severity={issue.severity} />
          <ConfidenceBadge confidence={issue.confidence} />
          <span className="text-[11px] text-muted">{issue.devices.join(" · ")}</span>
        </div>
        <h3 className="mt-2 text-base font-semibold leading-snug">{issue.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{issue.description}</p>
      </div>

      {issue.evidence.length > 0 && (
        <Section title="Evidence">
          <ul className="space-y-1 text-sm">
            {issue.evidence.map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-muted">–</span>
                <span className="break-words">{e}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {issue.actionHistory && (
        <Section title="Action history">
          <ol className="space-y-1 text-sm">
            {issue.actionHistory.map((a, i) => (
              <li key={i} className="flex items-start gap-2">
                {a.ok ? <Check size={15} className="mt-0.5 shrink-0 text-ok" /> : <X size={15} className="mt-0.5 shrink-0 text-high" />}
                <span className={a.ok ? "" : "text-high"}>{a.label}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}

      <Section title="Suggestion">
        <p className="text-sm leading-relaxed">{issue.suggestion}</p>
      </Section>

      {issue.targets.length > 0 && (
        <Section
          title={`Affected element${issue.targets.length > 1 ? `s (${issue.targets.length})` : ""}`}
          action={
            located ? (
              <button onClick={onLocate} className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
                <Crosshair size={12} /> Locate
              </button>
            ) : (
              <span className="text-xs text-muted">Not located on {device}</span>
            )
          }
        >
          <ul className="space-y-2">
            {issue.targets.slice(0, 8).map((t, i) => {
              const box = t.boxes[device];
              return (
                <li key={i} className="rounded-lg border border-line bg-panel-2 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <code className="font-mono text-xs font-semibold text-accent">{t.label}</code>
                    {box && (
                      <span className="shrink-0 font-mono text-[11px] text-muted">
                        {box.w}×{box.h} @ {box.x},{box.y}
                      </span>
                    )}
                  </div>
                  <button onClick={() => copy(t.selector)} className="group mt-1 flex w-full items-start gap-1.5 text-left" title="Copy selector">
                    <code className="flex-1 break-all font-mono text-[11px] text-muted">{t.selector}</code>
                    {copied === t.selector ? <Check size={12} className="mt-0.5 text-ok" /> : <Copy size={12} className="mt-0.5 text-muted opacity-0 group-hover:opacity-100" />}
                  </button>
                  {t.css && Object.keys(t.css).length > 0 && (
                    <pre className="scrollbar-thin mt-2 overflow-x-auto rounded-md bg-panel p-2 font-mono text-[11px] leading-relaxed">
                      {`${t.label} {\n${Object.entries(t.css)
                        .filter(([, v]) => v !== "" && v !== "undefined")
                        .map(([k, v]) => `  ${k}: ${v};`)
                        .join("\n")}\n}`}
                    </pre>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section title="Re-verify">
        <p className="mb-2 text-xs text-muted">Re-runs this check against the live site{issue.rule === "task/failed" ? " (replays the task)" : ""}.</p>
        <button
          onClick={reverify}
          disabled={verifying}
          className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium hover:border-accent disabled:opacity-60"
        >
          {verifying ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          {verifying ? "Verifying…" : "Re-verify"}
        </button>
        {issue.verification && (
          <div className="mt-2 flex items-start gap-2 rounded-lg bg-panel-2 p-2.5 text-sm">
            {issue.verification.status === "resolved" ? (
              <CircleCheck size={16} className="mt-0.5 shrink-0 text-ok" />
            ) : issue.verification.status === "present" ? (
              <CircleAlert size={16} className="mt-0.5 shrink-0 text-high" />
            ) : (
              <CircleHelp size={16} className="mt-0.5 shrink-0 text-muted" />
            )}
            <span>
              {issue.verification.detail}
              <span className="block text-[11px] text-muted">{new Date(issue.verification.at).toLocaleString()}</span>
            </span>
          </div>
        )}
      </Section>

      <p className="font-mono text-[10px] text-muted">rule: {issue.rule}</p>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}
