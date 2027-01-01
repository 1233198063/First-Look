"use client";

import { ArrowRight, Check, Loader2, Minus, Monitor, Smartphone, Tablet, TrendingDown, TrendingUp, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { IssueDiff, TaskDiff } from "@/lib/compare";
import { CATEGORY_META, DEVICES, siteLabel, type Capture, type Device, type Issue, type PageRecord, type Run, type TaskResult } from "@/lib/types";
import { CompareSlider } from "./CompareSlider";
import { CATEGORY_ICON, ConfidenceBadge, Logo, ScoreRing, SeverityBadge, sortIssues, timeAgo } from "./ui";

interface Side {
  run: Run;
  pages: PageRecord[];
  captures: Capture[];
  issues: Issue[];
  tasks: TaskResult[];
}
interface CompareData {
  before: Side;
  after: Side;
  issues: IssueDiff;
  tasks: TaskDiff[];
}

const DEVICE_ICON: Record<Device, typeof Monitor> = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };

export function CompareView({ beforeId, afterId }: { beforeId?: string; afterId?: string }) {
  const [data, setData] = useState<CompareData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");
  const [pageKey, setPageKey] = useState("home");

  useEffect(() => {
    if (!beforeId || !afterId) return;
    fetch(`/api/compare?before=${beforeId}&after=${afterId}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setData(d);
        const shared = DEVICES.find((x) => d.before.run.input.devices.includes(x) && d.after.run.input.devices.includes(x));
        if (shared) setDevice(shared);
      })
      .catch((e) => setError(e.message));
  }, [beforeId, afterId]);

  const pageKeys = useMemo(() => {
    if (!data) return [];
    const keys = [...data.after.pages, ...data.before.pages].map((p) => p.key);
    return [...new Set(keys)];
  }, [data]);

  const message = !beforeId || !afterId ? "Pick two reviews to compare from a review's version history." : error;
  if (message) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted">{message}</p>
        <Link href="/" className="text-sm text-accent hover:underline">
          Back to FirstLook
        </Link>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-screen items-center justify-center text-muted">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  const { before, after, issues, tasks } = data;
  const bCap = before.captures.find((c) => c.pageKey === pageKey && c.device === device);
  const aCap = after.captures.find((c) => c.pageKey === pageKey && c.device === device);
  const devices = DEVICES.filter((d) => before.run.input.devices.includes(d) || after.run.input.devices.includes(d));
  const scoreOf = (s: Side, c: string) => s.run.summary?.dimensions.find((d) => d.category === c)?.score;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
      <header className="flex flex-wrap items-center gap-3 py-4">
        <Link href="/">
          <Logo />
        </Link>
        <span className="h-5 w-px bg-line" />
        <h1 className="text-sm font-medium">Before &amp; After</h1>
        <span className="min-w-0 flex-1 truncate text-sm text-muted">{siteLabel(after.run.input)}</span>
        <Link href={`/runs/${before.run.id}`} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-accent">
          Before · {timeAgo(before.run.createdAt)}
        </Link>
        <ArrowRight size={14} className="text-muted" />
        <Link href={`/runs/${after.run.id}`} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white">
          After · {timeAgo(after.run.createdAt)}
        </Link>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Resolved" value={issues.resolved.length} tone="ok" icon={Check} />
        <Stat label="Still present" value={issues.persisting.length} tone="medium" icon={Minus} />
        <Stat label="New issues" value={issues.introduced.length} tone="high" icon={X} />
        <Stat
          label="Tasks passing"
          value={`${after.tasks.filter((t) => t.success).length}/${after.tasks.length}`}
          sub={`was ${before.tasks.filter((t) => t.success).length}/${before.tasks.length}`}
          tone={after.tasks.filter((t) => t.success).length >= before.tasks.filter((t) => t.success).length ? "ok" : "high"}
          icon={TrendingUp}
        />
      </section>

      {before.run.summary && after.run.summary && (
        <section className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {after.run.summary.dimensions.map((d) => {
            const b = scoreOf(before, d.category) ?? 0;
            const delta = d.score - b;
            const Icon = CATEGORY_ICON[d.category];
            return (
              <div key={d.category} className="flex items-center gap-2.5 rounded-xl border border-line bg-panel p-3">
                <ScoreRing score={d.score} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 truncate text-xs font-medium">
                    <Icon size={12} /> {CATEGORY_META[d.category].label}
                  </div>
                  <div className={`flex items-center gap-1 text-xs ${delta > 0 ? "text-ok" : delta < 0 ? "text-high" : "text-muted"}`}>
                    {delta > 0 ? <TrendingUp size={12} /> : delta < 0 ? <TrendingDown size={12} /> : <Minus size={12} />}
                    {b} → {d.score}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="mt-6 overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="flex gap-1 rounded-lg bg-panel-2 p-1">
            {pageKeys.map((k) => (
              <button key={k} onClick={() => setPageKey(k)} className={`rounded-md px-2.5 py-1 text-xs ${pageKey === k ? "bg-panel font-medium shadow-sm" : "text-muted"}`}>
                {k === "home" ? "Home" : `/${k}`}
              </button>
            ))}
          </div>
          <div className="flex gap-1 rounded-lg bg-panel-2 p-1">
            {devices.map((d) => {
              const Icon = DEVICE_ICON[d];
              return (
                <button key={d} onClick={() => setDevice(d)} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs capitalize ${device === d ? "bg-panel font-medium shadow-sm" : "text-muted"}`}>
                  <Icon size={13} /> {d}
                </button>
              );
            })}
          </div>
          <span className="ml-auto text-xs text-muted">Drag the handle to compare</span>
        </div>
        <div className="h-[70vh]">
          <CompareSlider before={bCap} after={aCap} />
        </div>
      </section>

      {tasks.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">Goal-based tasks</h2>
          <ul className="space-y-2">
            {tasks.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm">
                <TaskChange change={t.change} />
                <span className="min-w-0 flex-1">{t.goal}</span>
                <span className="text-xs text-muted">
                  {t.before ? `${t.before.success ? "✓" : "✗"} ${t.before.actions} actions` : "—"} → {t.after ? `${t.after.success ? "✓" : "✗"} ${t.after.actions} actions` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <IssueColumn title="Resolved" tone="ok" list={issues.resolved} />
        <IssueColumn title="Still present" tone="medium" list={issues.persisting.map((p) => p.after)} />
        <IssueColumn title="New issues" tone="high" list={issues.introduced} />
      </section>
    </div>
  );
}

function Stat({ label, value, sub, tone, icon: Icon }: { label: string; value: number | string; sub?: string; tone: "ok" | "medium" | "high"; icon: typeof Check }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-4">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ background: `var(--${tone === "ok" ? "ok" : tone})` }}>
        <Icon size={18} />
      </span>
      <div>
        <div className="text-2xl font-semibold">{value}</div>
        <div className="text-xs text-muted">
          {label}
          {sub ? ` · ${sub}` : ""}
        </div>
      </div>
    </motion.div>
  );
}

function TaskChange({ change }: { change: TaskDiff["change"] }) {
  const map: Record<TaskDiff["change"], [string, string]> = {
    fixed: ["Now passing", "var(--ok)"],
    regressed: ["Regressed", "var(--high)"],
    "still-passing": ["Still passing", "var(--ok)"],
    "still-failing": ["Still failing", "var(--high)"],
    new: ["New task", "var(--accent)"],
    removed: ["Not re-run", "var(--muted)"],
  };
  const [label, color] = map[change];
  return (
    <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
      {label}
    </span>
  );
}

function IssueColumn({ title, tone, list }: { title: string; tone: "ok" | "medium" | "high"; list: Issue[] }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-3">
      <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: `var(--${tone})` }} />
          {title}
        </span>
        <span className="text-muted">{list.length}</span>
      </h3>
      <ul className="space-y-2">
        {sortIssues(list).map((i) => {
          const Icon = CATEGORY_ICON[i.category];
          return (
            <li key={i.id} className="rounded-xl border border-line p-2.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
                <Icon size={11} /> {CATEGORY_META[i.category].label} · {i.pageKey}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <SeverityBadge severity={i.severity} />
                <ConfidenceBadge confidence={i.confidence} />
              </div>
              <p className={`mt-1 text-sm leading-snug ${tone === "ok" ? "text-muted line-through decoration-1" : ""}`}>{i.title}</p>
            </li>
          );
        })}
        {!list.length && <li className="px-1 text-sm text-muted">None</li>}
      </ul>
    </div>
  );
}
