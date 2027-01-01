import { openLocalSite, rebase } from "../local-site";
import { issues as issueStore, pages, runs, tasks as taskStore } from "../db";
import type { Issue, Verification } from "../types";
import { analyzeAttention } from "./attention";
import { fullPageScreenshot, launchBrowser, newDeviceContext, openAndSettle, snapshotDom } from "./browser";
import { accessibilityChecks } from "./checks/accessibility";
import { consistencyChecks } from "./checks/consistency";
import { hierarchyChecks } from "./checks/hierarchy";
import { linkChecks } from "./checks/links";
import { responsiveChecks } from "./checks/responsive";
import { llmEnabled } from "./llm";
import { runTask } from "./task-runner";

/**
 * Re-runs the single check that produced an issue against the live site and reports
 * whether the same fingerprint still appears.
 */
export async function reverifyIssue(issueId: string): Promise<Issue> {
  const issue = issueStore.get(issueId);
  if (!issue) throw new Error("Issue not found");
  const run = runs.get(issue.runId);
  if (!run) throw new Error("Run not found");
  const page = pages.list(run.id).find((p) => p.key === issue.pageKey);
  let startUrl = run.input.url;
  let url = page?.url ?? run.input.url;
  if (run.input.localPath) {
    // Local sites get a new port whenever FirstLook restarts.
    try {
      const site = await openLocalSite(run.input.localPath);
      const origin = new URL(site.url).origin;
      startUrl = rebase(startUrl, origin);
      url = rebase(url, origin);
    } catch (err) {
      const updated: Issue = { ...issue, verification: { status: "error", at: new Date().toISOString(), detail: err instanceof Error ? err.message : String(err) } };
      issueStore.saveAll([updated]);
      return updated;
    }
  }

  const finish = (v: Omit<Verification, "at">) => {
    const updated: Issue = { ...issue, verification: { ...v, at: new Date().toISOString() } };
    issueStore.saveAll([updated]);
    return updated;
  };

  if (issue.rule === "claude/vision") {
    return finish({ status: "unverifiable", detail: "AI observations are judgements, not measurements — re-run the full review to re-evaluate them." });
  }

  const browser = await launchBrowser();
  try {
    if (issue.rule === "task/failed") {
      const task = taskStore.list(run.id).find((t) => t.id === issue.taskId);
      const result = await runTask({
        runId: run.id, goal: task?.goal ?? issue.title, audience: run.input.audience, device: issue.devices[0],
        startUrl, browser, useClaude: llmEnabled(), log: () => {},
      });
      return finish(
        result.success
          ? { status: "resolved", detail: `Task now succeeds in ${result.actions} actions: ${result.verdict}` }
          : { status: "present", detail: `Task still fails: ${result.verdict}` },
      );
    }

    const found: string[] = [];
    for (const device of issue.devices) {
      const ctx = await newDeviceContext(browser, device);
      const p = await ctx.newPage();
      try {
        await openAndSettle(p, url);
        const snap = await snapshotDom(p);
        let list: Issue[] = [];
        if (issue.rule.startsWith("responsive/")) list = responsiveChecks(run.id, issue.pageKey, device, snap);
        else if (issue.rule.startsWith("axe/")) list = await accessibilityChecks(run.id, issue.pageKey, device, p);
        else if (issue.rule.startsWith("consistency/")) list = consistencyChecks(run.id, issue.pageKey, device, snap);
        else if (issue.rule.startsWith("usability/")) list = await linkChecks(run.id, issue.pageKey, device, snap, ctx.request);
        else if (issue.rule.startsWith("hierarchy/")) {
          const shot = await fullPageScreenshot(p, snap);
          const att = await analyzeAttention(shot.buffer, snap, shot.width, shot.height);
          list = hierarchyChecks(run.id, issue.pageKey, device, snap, att, run.input.goal);
        }
        if (list.some((i) => i.fingerprint === issue.fingerprint)) found.push(device);
      } finally {
        await ctx.close();
      }
    }
    return finish(
      found.length
        ? { status: "present", detail: `Still reproduces on ${found.join(", ")}.` }
        : { status: "resolved", detail: `No longer detected on ${issue.devices.join(", ")}.` },
    );
  } catch (err) {
    return finish({ status: "error", detail: err instanceof Error ? err.message.split("\n")[0] : String(err) });
  } finally {
    await browser.close().catch(() => {});
  }
}
