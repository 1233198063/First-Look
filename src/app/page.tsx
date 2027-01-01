"use client";

import { ArrowRight, Check, FlaskConical, FolderOpen, Globe, Laptop, Loader2, Monitor, Plus, Smartphone, Tablet, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, timeAgo } from "@/components/ui";
import { CATEGORIES, CATEGORY_META, type Device } from "@/lib/types";

const DEVICE_OPTIONS: { id: Device; label: string; width: string; icon: typeof Monitor }[] = [
  { id: "desktop", label: "Desktop", width: "1440px", icon: Monitor },
  { id: "tablet", label: "Tablet", width: "768px", icon: Tablet },
  { id: "mobile", label: "Mobile", width: "390px", icon: Smartphone },
];

interface RecentRun {
  id: string;
  url: string;
  local: boolean;
  status: string;
  createdAt: string;
  issueCount: number;
  highCount: number;
}

const DEMO_TASKS = [
  "Find the developer's most relevant AI project and open its live demo.",
  "Find the developer's most relevant AI project and open its GitHub repository.",
];

export default function Home() {
  const router = useRouter();
  const [source, setSource] = useState<"url" | "local">("url");
  const [url, setUrl] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [audience, setAudience] = useState("Technical Recruiters");
  const [goal, setGoal] = useState("Understand my background and explore my projects.");
  const [devices, setDevices] = useState<Device[]>(["desktop", "tablet", "mobile"]);
  const [tasks, setTasks] = useState<string[]>([]);
  const [taskDraft, setTaskDraft] = useState("");
  const [maxPages, setMaxPages] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRun[]>([]);
  const [demoVersion, setDemoVersion] = useState<"v1" | "v2">("v1");

  useEffect(() => {
    fetch("/api/runs").then((r) => r.json()).then(setRecent).catch(() => {});
    fetch("/api/demo-version").then((r) => r.json()).then((d) => setDemoVersion(d.version)).catch(() => {});
  }, []);

  const toggleDevice = (d: Device) =>
    setDevices((cur) => (cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : DEVICE_OPTIONS.map((o) => o.id).filter((x) => x === d || cur.includes(x))));

  const addTask = () => {
    const t = taskDraft.trim();
    if (t && tasks.length < 5) setTasks([...tasks, t]);
    setTaskDraft("");
  };

  const useDemo = () => {
    setSource("url");
    setUrl(`${window.location.origin}/demo/portfolio`);
    setAudience("Technical Recruiters");
    setGoal("Understand my background and explore my projects.");
    setTasks(DEMO_TASKS);
  };

  const switchDemo = async (v: "v1" | "v2") => {
    setDemoVersion(v);
    await fetch("/api/demo-version", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: v }) });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const pending = taskDraft.trim() ? [...tasks, taskDraft.trim()] : tasks;
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(source === "url" ? { url: url.trim() } : { localPath: localPath.trim() }),
          audience,
          goal,
          devices,
          tasks: pending,
          maxPages,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not start the review");
      router.push(`/runs/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="flex items-center justify-between py-5">
        <Logo className="text-lg" />
        <a href="#recent" className="text-sm text-muted hover:text-fg">
          Recent reviews
        </a>
      </header>

      <section className="grid gap-10 pt-8 lg:grid-cols-[1.05fr_1fr] lg:pt-14">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" /> AI Visual Review Agent
          </p>
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
            An AI design reviewer that <span className="text-accent">sees</span> your website, <span className="text-accent">interacts</span> with it, and helps you <span className="text-accent">improve</span> it.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted">
            FirstLook looks at a page like a UX designer, operates it like a QA engineer and pinpoints problems like a frontend engineer — with evidence, exact element locations and reproducible steps.
          </p>
          <ul className="mt-8 grid gap-2.5 sm:grid-cols-2">
            {CATEGORIES.map((c) => (
              <li key={c} className="rounded-xl border border-line bg-panel px-4 py-3">
                <div className="text-sm font-medium">{CATEGORY_META[c].label}</div>
                <div className="text-xs text-muted">{CATEGORY_META[c].question}</div>
              </li>
            ))}
          </ul>
        </motion.div>

        <motion.form
          onSubmit={submit}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08 }}
          className="rounded-2xl border border-line bg-panel p-5 shadow-sm sm:p-6"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Step 1 — Website & review goal</h2>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-panel-2 p-1" role="tablist" aria-label="Website source">
            {(
              [
                ["url", "Website URL", Globe],
                ["local", "Local files", FolderOpen],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={source === id}
                onClick={() => setSource(id)}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm ${source === id ? "bg-panel font-medium shadow-sm" : "text-muted hover:text-fg"}`}
              >
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
          {source === "url" ? (
            <>
              <label className="block text-sm font-medium" htmlFor="url">
                Website URL
              </label>
              <input
                id="url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://your-portfolio.dev  or  http://localhost:5173"
                className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-none focus:border-accent"
              />
            </>
          ) : (
            <>
              <label className="block text-sm font-medium" htmlFor="localPath">
                Folder or HTML file on this computer
              </label>
              <input
                id="localPath"
                required
                spellCheck={false}
                value={localPath}
                onChange={(e) => setLocalPath(e.target.value)}
                placeholder="C:\Users\you\portfolio  or  …\dist\index.html"
                className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2.5 font-mono text-sm outline-none focus:border-accent"
              />
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                FirstLook serves the folder on a private local server (127.0.0.1) so relative links and assets work. Plain HTML/CSS/JS works as-is; for React, Vue or Vite projects choose the
                built <code className="font-mono">dist/</code> folder — or run your dev server and use its <code className="font-mono">localhost</code> URL. Tip: in File Explorer, Shift + right-click
                the folder → “Copy as path”.
              </p>
            </>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium" htmlFor="audience">
                Target audience
              </label>
              <input
                id="audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium" htmlFor="pages">
                Pages to review
              </label>
              <select
                id="pages"
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-none focus:border-accent"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Start page only" : `Up to ${n} pages`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="mt-4 block text-sm font-medium" htmlFor="goal">
            Primary goal
          </label>
          <textarea
            id="goal"
            rows={2}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="mt-1.5 w-full resize-none rounded-lg border border-line bg-bg px-3 py-2.5 text-sm outline-none focus:border-accent"
          />

          <fieldset className="mt-4">
            <legend className="text-sm font-medium">Devices</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {DEVICE_OPTIONS.map(({ id, label, width, icon: Icon }) => {
                const on = devices.includes(id);
                return (
                  <button
                    type="button"
                    key={id}
                    onClick={() => toggleDevice(id)}
                    aria-pressed={on}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-xs transition ${on ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:border-muted"}`}
                  >
                    <Icon size={18} />
                    <span className="font-medium">{label}</span>
                    <span className="text-[10px] text-muted">{width}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4">
            <label className="block text-sm font-medium" htmlFor="task">
              Goal-based tasks <span className="font-normal text-muted">(optional — the agent proposes some if empty)</span>
            </label>
            <ul className="mt-1.5 space-y-1.5">
              {tasks.map((t, i) => (
                <li key={i} className="flex items-start gap-2 rounded-lg bg-panel-2 px-3 py-2 text-sm">
                  <span className="mt-0.5 text-xs text-muted">{i + 1}</span>
                  <span className="flex-1">{t}</span>
                  <button type="button" onClick={() => setTasks(tasks.filter((_, j) => j !== i))} aria-label="Remove task" className="text-muted hover:text-fg">
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
            {tasks.length < 5 && (
              <div className="mt-1.5 flex gap-2">
                <input
                  id="task"
                  value={taskDraft}
                  onChange={(e) => setTaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTask();
                    }
                  }}
                  placeholder="Find the developer's most relevant AI project and open its GitHub repository."
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
                />
                <button type="button" onClick={addTask} className="rounded-lg border border-line px-3 text-muted hover:text-fg" aria-label="Add task">
                  <Plus size={16} />
                </button>
              </div>
            )}
          </div>

          {error && <p className="mt-4 rounded-lg bg-[color-mix(in_srgb,var(--high)_12%,transparent)] px-3 py-2 text-sm text-high">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
            Start review
          </button>

          <div className="mt-5 rounded-xl border border-dashed border-line p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <FlaskConical size={15} className="text-accent" /> Demo portfolio
              </div>
              <div className="flex rounded-lg border border-line p-0.5 text-xs" role="group" aria-label="Demo version">
                {(["v1", "v2"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => switchDemo(v)}
                    className={`rounded-md px-2.5 py-1 ${demoVersion === v ? "bg-accent text-white" : "text-muted hover:text-fg"}`}
                  >
                    {v === "v1" ? "v1 · before" : "v2 · fixed"}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              A sample portfolio served at <code className="font-mono">/demo/portfolio</code>. Review v1, switch to v2 (“you fixed your site”), re-run, then compare.
            </p>
            <button type="button" onClick={useDemo} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
              <Laptop size={13} /> Fill the form with the demo
            </button>
          </div>
        </motion.form>
      </section>

      <section id="recent" className="mt-16">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Recent reviews</h2>
        {recent.length === 0 ? (
          <p className="text-sm text-muted">No reviews yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/runs/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-panel-2">
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                    {r.local && <FolderOpen size={14} className="shrink-0 text-muted" />}
                    <span className="truncate">{r.url}</span>
                  </span>
                  <span className="text-muted">
                    {r.issueCount} issues{r.highCount ? ` · ${r.highCount} high` : ""}
                  </span>
                  <span className={`inline-flex items-center gap-1 text-xs ${r.status === "done" ? "text-ok" : r.status === "failed" ? "text-high" : "text-accent"}`}>
                    {r.status === "done" ? <Check size={13} /> : r.status === "failed" ? <X size={13} /> : <Loader2 size={13} className="animate-spin" />}
                    {r.status}
                  </span>
                  <span className="w-24 text-right text-xs text-muted">{timeAgo(r.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
