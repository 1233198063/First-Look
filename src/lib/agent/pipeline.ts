import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Browser } from "playwright";
import { openLocalSite } from "../local-site";
import { captures, issues as issueStore, pages, relFile, runDir, runs, tasks as taskStore } from "../db";
import { DEVICE_PRESETS } from "../devices";
import { issueFingerprint } from "../fingerprint";
import type { Capture, Device, Issue, PageRecord, PlanStep, ReviewInput, Run, TaskResult } from "../types";
import { analyzeAttention, type AttentionAnalysis } from "./attention";
import { discoverPages, fullPageScreenshot, launchBrowser, newDeviceContext, openAndSettle, pageKey, snapshotDom } from "./browser";
import { accessibilityChecks } from "./checks/accessibility";
import { consistencyChecks } from "./checks/consistency";
import { hierarchyChecks } from "./checks/hierarchy";
import { linkChecks } from "./checks/links";
import { responsiveChecks } from "./checks/responsive";
import { mergeAcrossDevices } from "./checks/util";
import type { DomSnapshot } from "./inpage";
import { describeLlmError, llmEnabled, MODEL } from "./llm";
import { applySummary, buildSummary, planHeuristic, planWithClaude, summarizeWithClaude, visionReview } from "./review-llm";
import { labelFor, runTask } from "./task-runner";

export const PLAN_TEMPLATE: { id: string; label: string }[] = [
  { id: "plan", label: "Plan the review" },
  { id: "open", label: "Open website & discover pages" },
  { id: "capture", label: "Screenshots & DOM analysis" },
  { id: "hierarchy", label: "Visual hierarchy & attention" },
  { id: "responsive", label: "Responsive layout check" },
  { id: "tasks", label: "Goal-based task execution" },
  { id: "accessibility", label: "Accessibility audit (axe-core)" },
  { id: "consistency", label: "Design consistency & links" },
  { id: "verify", label: "Verify & summarize issues" },
  { id: "report", label: "Build interactive report" },
];

export function createRun(input: ReviewInput): Run {
  const run: Run = {
    id: randomUUID(),
    input,
    status: "queued",
    createdAt: new Date().toISOString(),
    plan: PLAN_TEMPLATE.map((s) => ({ ...s, status: "pending" })),
    log: [],
    llm: llmEnabled(),
    model: llmEnabled() ? MODEL : undefined,
  };
  runs.save(run);
  return run;
}

/** Primary device: the one used for single-device work (tasks, link and consistency checks). */
export const primaryDevice = (devices: Device[]): Device => (["desktop", "mobile", "tablet"] as Device[]).find((d) => devices.includes(d)) ?? devices[0];

interface CaptureWork {
  page: PageRecord;
  device: Device;
  snapshot: DomSnapshot;
  screenshot: Buffer;
  capture: Capture;
  attention?: AttentionAnalysis;
  heatmap?: Buffer;
}

export async function executeRun(runId: string): Promise<void> {
  const run = runs.get(runId);
  if (!run) throw new Error(`Run ${runId} not found`);
  const input = run.input;
  const save = () => runs.save(run);
  const log = (message: string) => {
    run.log.push({ at: new Date().toISOString(), message });
    if (run.log.length > 400) run.log.splice(0, run.log.length - 400);
    save();
  };
  const stepOf = (id: string) => run.plan.find((s) => s.id === id) as PlanStep;
  const setStep = (id: string, patch: Partial<PlanStep>) => {
    Object.assign(stepOf(id), patch);
    save();
  };
  async function step(id: string, fn: () => Promise<string | void>, fatal = false) {
    setStep(id, { status: "running", startedAt: new Date().toISOString() });
    try {
      const detail = await fn();
      setStep(id, { status: "done", finishedAt: new Date().toISOString(), ...(detail ? { detail } : {}) });
    } catch (err) {
      const msg = err instanceof Error ? err.message.split("\n")[0] : String(err);
      log(`✗ ${stepOf(id).label}: ${msg}`);
      setStep(id, { status: "failed", finishedAt: new Date().toISOString(), detail: msg });
      if (fatal) throw err;
    }
  }

  const all: Issue[] = [];
  const addIssues = (list: Issue[]) => {
    all.push(...list);
    issueStore.saveAll(list);
  };

  run.status = "running";
  save();
  const dir = runDir(runId);
  const primary = primaryDevice(input.devices);
  let browser: Browser | null = null;
  let taskGoals: string[] = input.tasks;
  let focus: string[] = [];
  const pageList: PageRecord[] = [];
  const work: CaptureWork[] = [];
  const axeIssues: Issue[] = [];
  const linkIssues: Issue[] = [];
  const firstNoticed: string[] = [];
  const taskResults: TaskResult[] = [];

  try {
    if (input.localPath) {
      // Make sure the loopback server for the folder is up (it may have been restarted since the run was queued).
      const site = await openLocalSite(input.localPath);
      input.url = site.url;
      log(`Serving local site ${site.root} at ${site.url}${site.note ? ` — ${site.note}` : ""}`);
    }
    await step("plan", async () => {
      let plan = planHeuristic(input);
      if (run.llm) {
        try {
          plan = await planWithClaude(input);
        } catch (err) {
          log(`Claude planning unavailable (${describeLlmError(err)}); using heuristic plan.`);
        }
      }
      focus = plan.focus;
      if (!taskGoals.length) taskGoals = plan.tasks.slice(0, 3);
      log(`Plan: ${input.devices.length} device(s), up to ${input.maxPages} page(s), ${taskGoals.length} task(s).`);
      taskGoals.forEach((t) => log(`Task: ${t}`));
      return `${taskGoals.length} task${taskGoals.length === 1 ? "" : "s"} · ${focus.length} focus areas`;
    });

    await step(
      "open",
      async () => {
        browser = await launchBrowser();
        const ctx = await newDeviceContext(browser, primary);
        const page = await ctx.newPage();
        const { status } = await openAndSettle(page, input.url);
        if (status && status >= 400) throw new Error(`Website responded ${status}`);
        const snap = await snapshotDom(page);
        await ctx.close();
        const urls = [input.url, ...discoverPages(snap, input.url, input.maxPages - 1)];
        urls.forEach((u, order) => {
          const rec: PageRecord = { runId, key: pageKey(u, input.url), url: u, title: order === 0 ? snap.title : "", order };
          if (pageList.some((p) => p.key === rec.key)) return;
          pageList.push(rec);
          pages.save(rec);
        });
        log(`Opened ${input.url} (${status ?? "?"}) — reviewing ${pageList.length} page(s): ${pageList.map((p) => p.key).join(", ")}`);
        return `${pageList.length} page${pageList.length === 1 ? "" : "s"}`;
      },
      true,
    );

    await step("capture", async () => {
      for (const device of input.devices) {
        const ctx = await newDeviceContext(browser!, device);
        for (const p of pageList) {
          setStep("capture", { detail: `${DEVICE_PRESETS[device].label} · ${p.key}` });
          const page = await ctx.newPage();
          try {
            await openAndSettle(page, p.url);
            const snapshot = await snapshotDom(page);
            const shot = await fullPageScreenshot(page, snapshot);
            const name = `${p.key.replace(/[^\w-]/g, "_")}-${device}.jpg`;
            fs.writeFileSync(path.join(dir, name), shot.buffer);
            if (!p.title) {
              p.title = snapshot.title;
              pages.save(p);
            }
            const capture: Capture = {
              runId, pageKey: p.key, device, viewport: snapshot.viewport,
              width: shot.width, height: shot.height, screenshot: relFile(runId, name),
            };
            captures.save(capture);
            work.push({ page: p, device, snapshot, screenshot: shot.buffer, capture });
            // axe needs the live page, so it runs here; results are reported in the accessibility step.
            axeIssues.push(...(await accessibilityChecks(runId, p.key, device, page).catch((e) => (log(`axe failed on ${p.key}/${device}: ${e.message}`), []))));
            if (device === primary) linkIssues.push(...(await linkChecks(runId, p.key, device, snapshot, ctx.request)));
            log(`Captured ${p.key} on ${device}: ${shot.width}×${shot.height}px, ${snapshot.elements.length} elements`);
          } catch (err) {
            log(`Could not capture ${p.url} on ${device}: ${err instanceof Error ? err.message.split("\n")[0] : err}`);
          } finally {
            await page.close().catch(() => {});
          }
        }
        await ctx.close();
      }
      if (!work.length) throw new Error("No page could be captured");
      return `${work.length} capture${work.length === 1 ? "" : "s"}`;
    }, true);

    await step("hierarchy", async () => {
      const found: Issue[] = [];
      for (const w of work) {
        const att = await analyzeAttention(w.screenshot, w.snapshot, w.capture.width, w.capture.height);
        const name = `${w.page.key.replace(/[^\w-]/g, "_")}-${w.device}-attention.png`;
        fs.writeFileSync(path.join(dir, name), att.heatmapPng);
        w.attention = att;
        w.heatmap = att.heatmapPng;
        w.capture.attentionMap = relFile(runId, name);
        w.capture.attention = { regions: att.regions, clutter: att.clutter, aboveFoldShare: att.aboveFoldShare };
        captures.save(w.capture);
        found.push(...hierarchyChecks(runId, w.page.key, w.device, w.snapshot, att, input.goal));
      }
      const merged = mergeAcrossDevices(found);
      addIssues(merged);

      if (run.llm) {
        for (const w of work.filter((x) => x.device === primary)) {
          setStep("hierarchy", { detail: `Claude vision review · ${w.page.key}` });
          try {
            const res = await visionReview({
              runId, pageKey: w.page.key, device: w.device, input, screenshot: w.screenshot, heatmap: w.heatmap!,
              snapshot: w.snapshot, regions: w.attention!.regions, measuredTitles: [...all, ...axeIssues, ...linkIssues].map((i) => i.title),
            });
            if (w.page.key === "home") firstNoticed.push(...res.firstNoticed);
            addIssues(res.issues);
          } catch (err) {
            log(`Claude vision review skipped for ${w.page.key}: ${describeLlmError(err)}`);
          }
        }
      }
      const home = work.find((w) => w.page.key === "home" && w.device === primary);
      if (!firstNoticed.length && home?.attention) firstNoticed.push(...home.attention.regions.slice(0, 3).map((r) => r.label));
      log(`Predicted first fixations (${primary}): ${firstNoticed.join(" → ") || "n/a"}`);
      return `${merged.length} heuristic${run.llm ? " + Claude" : ""} findings`;
    });

    await step("responsive", async () => {
      const merged = mergeAcrossDevices(work.flatMap((w) => responsiveChecks(runId, w.page.key, w.device, w.snapshot)));
      addIssues(merged);
      return `${merged.length} issue${merged.length === 1 ? "" : "s"} across ${input.devices.length} device(s)`;
    });

    await step("tasks", async () => {
      for (const goal of taskGoals) {
        setStep("tasks", { detail: goal });
        log(`Running task on ${primary}: ${goal}`);
        let result: TaskResult;
        try {
          result = await runTask({ runId, goal, audience: input.audience, device: primary, startUrl: input.url, browser: browser!, useClaude: run.llm, log });
        } catch (err) {
          log(`Task failed to run: ${describeLlmError(err)}`);
          continue;
        }
        taskResults.push(result);
        taskStore.save(result);
        log(`${result.success ? "✓" : "✗"} ${goal} — ${result.verdict} (${result.actions} actions, ${(result.durationMs / 1000).toFixed(1)}s)`);
        if (!result.success) {
          const failed = result.steps.filter((s) => !s.ok);
          addIssues([
            {
              id: randomUUID(),
              runId,
              pageKey: "home",
              category: "usability",
              severity: "high",
              confidence: "verified",
              rule: "task/failed",
              fingerprint: issueFingerprint({ category: "usability", rule: "task/failed", pageKey: "home", extra: goal.trim().toLowerCase() }),
              title: `The agent could not complete: “${goal}”`,
              description: result.verdict,
              suggestion: failed.length
                ? `Fix the failing interaction (“${failed[0].target ?? failed[0].action}”${failed[0].error ? `: ${failed[0].error}` : ""}) and make the path to this goal visible without hover.`
                : "Make the path to this goal visible and clearly labelled from the home page.",
              evidence: [`Device: ${primary}`, `Actions: ${result.actions}`, `Failed interactions: ${result.failedInteractions}`, `Agent: ${result.mode}`],
              devices: [primary],
              targets: [],
              actionHistory: result.steps.map((s) => ({ label: labelFor(s) + (s.error ? ` — ${s.error}` : ""), ok: s.ok })),
              taskId: result.id,
            },
          ]);
        }
      }
      const passed = taskResults.filter((t) => t.success).length;
      return `${passed}/${taskResults.length} tasks succeeded`;
    });

    await step("accessibility", async () => {
      const merged = mergeAcrossDevices(axeIssues);
      addIssues(merged);
      return `${merged.length} axe-core rule violation${merged.length === 1 ? "" : "s"}`;
    });

    await step("consistency", async () => {
      const found = work.filter((w) => w.device === primary).flatMap((w) => consistencyChecks(runId, w.page.key, w.device, w.snapshot));
      addIssues([...found, ...linkIssues]);
      return `${found.length} consistency · ${linkIssues.length} link issue${linkIssues.length === 1 ? "" : "s"}`;
    });

    await step("verify", async () => {
      let final = all;
      let claudeSummary: Parameters<typeof buildSummary>[3];
      if (run.llm) {
        try {
          const s = await summarizeWithClaude(input, all, taskResults, firstNoticed);
          final = applySummary(all, s);
          claudeSummary = { headline: s.headline, answers: s.answers };
        } catch (err) {
          log(`Claude summary unavailable (${describeLlmError(err)}); using measured summary.`);
        }
      }
      const summary = buildSummary(final, taskResults, focus, claudeSummary);
      if (firstNoticed.length) {
        const d = summary.dimensions.find((x) => x.category === "visual-hierarchy")!;
        if (summary.generatedBy === "heuristic") d.answer = `Predicted first fixations: ${firstNoticed.join(" → ")}. ${d.answer}`;
      }
      run.summary = summary;
      issueStore.replaceForRun(runId, final);
      return `${final.length} issues · ${final.filter((i) => i.confidence === "verified").length} verified`;
    });

    await step("report", async () => "Ready");
    run.status = "done";
  } catch (err) {
    run.status = "failed";
    run.error = err instanceof Error ? err.message.split("\n")[0] : String(err);
    for (const s of run.plan) if (s.status === "pending" || s.status === "running") s.status = "skipped";
  } finally {
    run.finishedAt = new Date().toISOString();
    save();
    await (browser as Browser | null)?.close().catch(() => {});
  }
}

const globalJobs = globalThis as unknown as { __firstlookJobs?: Map<string, Promise<void>> };

export function startRun(input: ReviewInput): Run {
  const run = createRun(input);
  globalJobs.__firstlookJobs ??= new Map();
  const job = executeRun(run.id)
    .catch((err) => console.error("[firstlook] run failed", err))
    .finally(() => globalJobs.__firstlookJobs?.delete(run.id));
  globalJobs.__firstlookJobs.set(run.id, job);
  return run;
}

export function runJob(runId: string): Promise<void> | undefined {
  return globalJobs.__firstlookJobs?.get(runId);
}
