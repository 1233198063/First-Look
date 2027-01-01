"use client";

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  Columns2,
  FileText,
  GitCompare,
  History,
  Layers,
  Loader2,
  Minus,
  Monitor,
  Plus,
  RotateCcw,
  ScanEye,
  Smartphone,
  SquareDashedMousePointer,
  Tablet,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEVICE_PRESETS } from "@/lib/devices";
import { CATEGORIES, CATEGORY_META, siteLabel, type Category, type Device, type Issue, type PlanStep } from "@/lib/types";
import { Canvas, type Zoom } from "./Canvas";
import { CompareSlider } from "./CompareSlider";
import { IssueCard, IssueDetail } from "./IssuePanels";
import { SummaryPanel, TasksPanel } from "./RunPanels";
import { AllIcon, CATEGORY_ICON, Logo, ScoreRing, sortIssues, timeAgo, type RunBundle } from "./ui";

const DEVICE_ICON: Record<Device, typeof Monitor> = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
type Tab = "issues" | "tasks" | "summary";

export function Workbench({ runId }: { runId: string }) {
  const router = useRouter();
  const [data, setData] = useState<RunBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<Device | null>(null);
  const [pageKey, setPageKey] = useState("home");
  const [category, setCategory] = useState<Category | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [locateTick, setLocateTick] = useState(0);
  const [tab, setTab] = useState<Tab>("issues");
  const [showIssues, setShowIssues] = useState(true);
  const [showAttention, setShowAttention] = useState(false);
  const [showRegions, setShowRegions] = useState(false);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [compareWith, setCompareWith] = useState<RunBundle | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [preview, setPreview] = useState<{ src: string; caption: string } | null>(null);
  const [rerunning, setRerunning] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/runs/${runId}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? "This review does not exist." : "Could not load the review.");
        setData((await res.json()) as RunBundle);
      })
      .catch((e: Error) => setError(e.message));
  }, [runId]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const running = data && (data.run.status === "running" || data.run.status === "queued");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 1200);
    return () => clearInterval(t);
  }, [running, load]);

  const activeDevice: Device = device ?? data?.run.input.devices[0] ?? "desktop";

  // Previous version of the same site, for the Before / After toggle.
  const previous = useMemo(() => {
    if (!data) return undefined;
    const idx = data.history.findIndex((h) => h.id === runId);
    return data.history.slice(idx + 1).find((h) => h.status === "done");
  }, [data, runId]);

  useEffect(() => {
    if (!compareMode || !previous || compareWith?.run.id === previous.id) return;
    fetch(`/api/runs/${previous.id}`)
      .then((r) => r.json())
      .then(setCompareWith)
      .catch(() => {});
  }, [compareMode, previous, compareWith]);

  const pageIssues = useMemo(() => (data ? data.issues.filter((i) => i.pageKey === pageKey && i.devices.includes(activeDevice)) : []), [data, pageKey, activeDevice]);
  const sorted = useMemo(() => sortIssues(pageIssues), [pageIssues]);
  const numbering = useMemo(() => new Map(sorted.map((i, k) => [i.id, k + 1])), [sorted]);
  const visibleIssues = category === "all" ? sorted : sorted.filter((i) => i.category === category);
  const selected = sorted.find((i) => i.id === selectedId) ?? null;
  const capture = data?.captures.find((c) => c.pageKey === pageKey && c.device === activeDevice);
  const prevCapture = compareWith?.captures.find((c) => c.pageKey === pageKey && c.device === activeDevice);

  const select = (id: string) => {
    setSelectedId(id);
    setTab("issues");
    setCompareMode(false);
    setLocateTick((t) => t + 1);
  };

  const updateIssue = (i: Issue) => setData((d) => (d ? { ...d, issues: d.issues.map((x) => (x.id === i.id ? i : x)) } : d));

  async function rerun() {
    if (!data) return;
    setRerunning(true);
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data.run.input, baselineRunId: data.run.id }),
    });
    const d = await res.json();
    if (res.ok) router.push(`/runs/${d.id}`);
    else setRerunning(false);
  }

  if (error) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted">{error}</p>
        <Link href="/" className="text-sm text-accent hover:underline">
          Start a new review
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

  const { run } = data;
  const counts = (c: Category | "all") => (c === "all" ? pageIssues.length : pageIssues.filter((i) => i.category === c).length);
  const idx = selected ? visibleIssues.findIndex((i) => i.id === selected.id) : -1;

  return (
    <div className="flex h-screen flex-col overflow-hidden lg:h-screen">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
        <Link href="/" aria-label="FirstLook home">
          <Logo />
        </Link>
        <span className="h-5 w-px bg-line" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-medium" title={run.input.localPath ? `Served at ${run.input.url}` : undefined}>
            {run.input.localPath && <span className="shrink-0 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">Local</span>}
            <span className="truncate">{siteLabel(run.input)}</span>
          </div>
          <div className="truncate text-[11px] text-muted">
            {run.input.audience} · {run.input.goal}
          </div>
        </div>
        <StatusPill status={run.status} />
        <div className="hidden items-center gap-1.5 xl:flex">
          {run.summary?.dimensions.map((d) => {
            const Icon = CATEGORY_ICON[d.category];
            return (
              <button key={d.category} onClick={() => setCategory(d.category)} title={`${CATEGORY_META[d.category].label}: ${d.score}/100`} className="flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-panel-2">
                <Icon size={14} className="text-muted" />
                <ScoreRing score={d.score} size={28} />
              </button>
            );
          })}
        </div>
        {previous && (
          <Link href={`/compare?before=${previous.id}&after=${run.id}`} className="hidden items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:border-accent sm:inline-flex">
            <GitCompare size={14} /> Compare
          </Link>
        )}
        <button onClick={rerun} disabled={!!running || rerunning} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {rerunning ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
          <span className="hidden sm:inline">Re-run review</span>
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-auto lg:grid-cols-[250px_minmax(0,1fr)_400px] lg:overflow-hidden">
        {/* Left panel */}
        <aside className="scrollbar-thin space-y-6 overflow-y-auto border-r border-line bg-panel p-4">
          <PanelSection title="Pages" icon={FileText}>
            <ul className="space-y-0.5">
              {data.pages.map((p) => {
                const n = data.issues.filter((i) => i.pageKey === p.key).length;
                return (
                  <li key={p.key}>
                    <button
                      onClick={() => {
                        setPageKey(p.key);
                        setSelectedId(null);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${pageKey === p.key ? "bg-accent-soft font-medium" : "hover:bg-panel-2"}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{p.key === "home" ? "Home" : `/${p.key}`}</span>
                        {p.title && <span className="block truncate text-[11px] font-normal text-muted">{p.title}</span>}
                      </span>
                      <span className="text-xs text-muted">{n}</span>
                    </button>
                  </li>
                );
              })}
              {!data.pages.length && <li className="text-xs text-muted">Discovering pages…</li>}
            </ul>
          </PanelSection>

          <PanelSection title="Agent progress" icon={Layers}>
            <ol className="space-y-1.5">
              {run.plan.map((s) => (
                <StepRow key={s.id} step={s} />
              ))}
            </ol>
            {run.error && <p className="mt-2 text-xs text-high">{run.error}</p>}
            {running && run.log.length > 0 && <p className="mt-2 line-clamp-2 font-mono text-[10px] text-muted">{run.log[run.log.length - 1].message}</p>}
            <p className="mt-2 text-[11px] text-muted">{run.llm ? `Claude · ${run.model}` : "Heuristic mode — add ANTHROPIC_API_KEY for Claude"}</p>
          </PanelSection>

          <PanelSection title="Device" icon={Monitor}>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-panel-2 p-1">
              {run.input.devices.map((d) => {
                const Icon = DEVICE_ICON[d];
                return (
                  <button
                    key={d}
                    onClick={() => setDevice(d)}
                    aria-pressed={activeDevice === d}
                    title={DEVICE_PRESETS[d].label}
                    className={`flex flex-col items-center gap-0.5 rounded-md py-1.5 text-[11px] capitalize ${activeDevice === d ? "bg-panel font-medium shadow-sm" : "text-muted hover:text-fg"}`}
                  >
                    <Icon size={15} />
                    {d}
                  </button>
                );
              })}
            </div>
          </PanelSection>

          <PanelSection title="Issue categories" icon={AllIcon}>
            <ul className="space-y-0.5">
              {(["all", ...CATEGORIES] as const).map((c) => {
                const Icon = c === "all" ? AllIcon : CATEGORY_ICON[c];
                return (
                  <li key={c}>
                    <button
                      onClick={() => setCategory(c)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${category === c ? "bg-accent-soft font-medium" : "hover:bg-panel-2"}`}
                    >
                      <Icon size={14} className="text-muted" />
                      <span className="flex-1">{c === "all" ? "All issues" : CATEGORY_META[c].label}</span>
                      <span className="text-xs text-muted">{counts(c)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </PanelSection>

          <PanelSection title="Version history" icon={History}>
            <ul className="space-y-1">
              {data.history.map((h, i) => (
                <li key={h.id} className={`rounded-lg border px-2 py-1.5 text-xs ${h.id === runId ? "border-accent bg-accent-soft" : "border-line"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/runs/${h.id}`} className="font-medium hover:underline">
                      v{data.history.length - i} · {timeAgo(h.createdAt)}
                    </Link>
                    <span className="text-muted">{h.issueCount} issues</span>
                  </div>
                  {h.id !== runId && h.status === "done" && (
                    <Link
                      href={new Date(h.createdAt) < new Date(run.createdAt) ? `/compare?before=${h.id}&after=${runId}` : `/compare?before=${runId}&after=${h.id}`}
                      className="mt-0.5 inline-flex items-center gap-1 text-accent hover:underline"
                    >
                      <GitCompare size={11} /> Compare with this version
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </PanelSection>
        </aside>

        {/* Center */}
        <main className="flex min-h-[70vh] min-w-0 flex-col bg-canvas lg:min-h-0">
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-2">
            <Toggle on={showIssues} onClick={() => setShowIssues((v) => !v)} icon={SquareDashedMousePointer} label="Issues" />
            <Toggle on={showAttention} onClick={() => setShowAttention((v) => !v)} icon={ScanEye} label="Predicted Attention Map" />
            <Toggle on={showRegions} onClick={() => setShowRegions((v) => !v)} icon={Layers} label="Fixation order" />
            {previous && <Toggle on={compareMode} onClick={() => setCompareMode((v) => !v)} icon={Columns2} label="Before / After" />}
            <div className="ml-auto flex items-center gap-1 rounded-lg bg-panel-2 p-0.5 text-xs">
              <button onClick={() => setZoom((z) => Math.max(0.1, (z === "fit" ? 0.5 : z) - 0.1))} className="rounded-md p-1.5 hover:bg-panel" aria-label="Zoom out">
                <Minus size={13} />
              </button>
              <button onClick={() => setZoom("fit")} className={`rounded-md px-2 py-1 ${zoom === "fit" ? "bg-panel font-medium shadow-sm" : ""}`}>
                Fit
              </button>
              <button onClick={() => setZoom(1)} className={`rounded-md px-2 py-1 ${zoom === 1 ? "bg-panel font-medium shadow-sm" : ""}`}>
                100%
              </button>
              <button onClick={() => setZoom((z) => Math.min(2, (z === "fit" ? 0.5 : z) + 0.1))} className="rounded-md p-1.5 hover:bg-panel" aria-label="Zoom in">
                <Plus size={13} />
              </button>
              <span className="w-10 text-center font-mono text-muted">{zoom === "fit" ? "fit" : `${Math.round(zoom * 100)}%`}</span>
            </div>
          </div>
          {showAttention && !compareMode && (
            <div className="shrink-0 border-b border-line bg-accent-soft px-3 py-1.5 text-[11px] text-fg">
              <strong>Predicted Attention Map</strong> — a saliency-model prediction of where attention is likely to go (red = highest). It is not eye-tracking data.
            </div>
          )}
          <div className="relative min-h-0 flex-1">
            {compareMode && previous ? (
              <CompareSlider before={prevCapture} after={capture} beforeLabel={`Before · ${timeAgo(previous.createdAt)}`} afterLabel="After · this run" />
            ) : (
              <Canvas
                key={`${pageKey}-${activeDevice}`}
                locateTick={locateTick}
                capture={capture}
                device={activeDevice}
                issues={visibleIssues}
                numbering={numbering}
                selectedId={selectedId}
                onSelect={select}
                showIssues={showIssues}
                showAttention={showAttention}
                showRegions={showRegions}
                zoom={zoom}
              />
            )}
            {running && !capture && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted">
                <Loader2 className="animate-spin text-accent" />
                {run.plan.find((s) => s.status === "running")?.label ?? "Starting…"}
              </div>
            )}
          </div>
        </main>

        {/* Right panel */}
        <aside className="flex min-h-0 flex-col border-l border-line bg-panel">
          <div className="flex shrink-0 gap-1 border-b border-line p-2">
            {(
              [
                ["issues", `Issues ${pageIssues.length}`],
                ["tasks", `Tasks ${data.tasks.length}`],
                ["summary", "Summary"],
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button key={t} onClick={() => setTab(t)} className={`flex-1 rounded-lg px-2 py-1.5 text-sm ${tab === t ? "bg-panel-2 font-medium" : "text-muted hover:text-fg"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
            {tab === "issues" &&
              (selected ? (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <button onClick={() => setSelectedId(null)} className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
                      <ArrowLeft size={14} /> All issues
                    </button>
                    <div className="flex items-center gap-1">
                      <button disabled={idx <= 0} onClick={() => select(visibleIssues[idx - 1].id)} className="rounded-md p-1 hover:bg-panel-2 disabled:opacity-30" aria-label="Previous issue">
                        <ChevronLeft size={16} />
                      </button>
                      <span className="text-xs text-muted">
                        {idx + 1}/{visibleIssues.length}
                      </span>
                      <button
                        disabled={idx < 0 || idx >= visibleIssues.length - 1}
                        onClick={() => select(visibleIssues[idx + 1].id)}
                        className="rounded-md p-1 hover:bg-panel-2 disabled:opacity-30"
                        aria-label="Next issue"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                  <IssueDetail issue={selected} n={numbering.get(selected.id) ?? 0} device={activeDevice} onUpdated={updateIssue} onLocate={() => select(selected.id)} />
                </div>
              ) : (
                <div className="space-y-2">
                  {visibleIssues.length === 0 && <p className="text-sm text-muted">{running ? "Issues will appear here as the agent finds them…" : "No issues in this view."}</p>}
                  <AnimatePresence initial={false}>
                    {visibleIssues.map((i) => (
                      <motion.div key={i.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                        <IssueCard issue={i} n={numbering.get(i.id) ?? 0} selected={false} onClick={() => select(i.id)} />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              ))}
            {tab === "tasks" && <TasksPanel tasks={data.tasks} onPreview={(src, caption) => setPreview({ src, caption })} />}
            {tab === "summary" && <SummaryPanel summary={run.summary} capture={data.captures.find((c) => c.pageKey === pageKey && c.device === activeDevice)} />}
          </div>
        </aside>
      </div>

      <AnimatePresence>
        {preview && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
            onClick={() => setPreview(null)}
            role="dialog"
            aria-modal
            aria-label={preview.caption}
          >
            <div className="max-h-full max-w-5xl overflow-auto rounded-xl bg-panel p-3" onClick={(e) => e.stopPropagation()}>
              <div className="mb-2 flex items-center justify-between gap-4 text-sm">
                <span>{preview.caption}</span>
                <button onClick={() => setPreview(null)} aria-label="Close" className="text-muted hover:text-fg">
                  <X size={16} />
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview.src} alt={preview.caption} className="max-h-[80vh] w-auto rounded-lg" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PanelSection({ title, icon: Icon, children }: { title: string; icon: typeof Monitor; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
        <Icon size={12} /> {title}
      </h3>
      {children}
    </section>
  );
}

function StepRow({ step }: { step: PlanStep }) {
  const icon =
    step.status === "done" ? (
      <CircleCheck size={15} className="text-ok" />
    ) : step.status === "running" ? (
      <Loader2 size={15} className="animate-spin text-accent" />
    ) : step.status === "failed" ? (
      <CircleX size={15} className="text-high" />
    ) : (
      <CircleDashed size={15} className="text-muted" />
    );
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className={step.status === "pending" || step.status === "skipped" ? "text-muted" : ""}>{step.label}</span>
        {step.detail && <span className="block truncate text-[11px] text-muted">{step.detail}</span>}
      </span>
    </li>
  );
}

function Toggle({ on, onClick, icon: Icon, label }: { on: boolean; onClick: () => void; icon: typeof Monitor; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${on ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg"}`}
    >
      <Icon size={13} /> {label}
    </button>
  );
}

function StatusPill({ status }: { status: string }) {
  const cls =
    status === "done"
      ? "text-ok bg-[color-mix(in_srgb,var(--ok)_12%,transparent)]"
      : status === "failed"
        ? "text-high bg-[color-mix(in_srgb,var(--high)_12%,transparent)]"
        : "text-accent bg-accent-soft";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium capitalize ${cls}`}>
      {(status === "running" || status === "queued") && <Loader2 size={12} className="animate-spin" />}
      {status === "done" ? "Review complete" : status}
    </span>
  );
}
