import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Browser, BrowserContext, Page } from "playwright";
import { z } from "zod";
import { relFile, runDir } from "../db";
import type { Device, TaskResult, TaskStep } from "../types";
import { newDeviceContext } from "./browser";
import { goalKeywords } from "./checks/hierarchy";
import { MARK_INTERACTIVE_SCRIPT, type InteractiveElement } from "./inpage";
import { imageBlock, structured, textBlock } from "./llm";

export const MAX_TASK_STEPS = 12;

const DecisionSchema = z.object({
  observation: z.string().describe("What is visible right now that matters for the goal"),
  reasoning: z.string().describe("Why the chosen action moves toward the goal"),
  action: z.enum(["click", "scroll_down", "scroll_up", "type", "back", "finish"]),
  element_id: z.number().int().nullable().describe("data-fl-id of the element for click/type, else null"),
  text: z.string().nullable().describe("Text to type for the type action, else null"),
  success: z.boolean().nullable().describe("For finish: whether the goal was accomplished"),
  verdict: z.string().nullable().describe("For finish: one-sentence outcome"),
});
type Decision = z.infer<typeof DecisionSchema>;

interface Observation {
  url: string;
  title: string;
  status: number | null;
  elements: InteractiveElement[];
  screenshot: Buffer;
}

interface HistoryEntry {
  label: string;
  ok: boolean;
  url: string;
  key?: string;
}

const SYSTEM = `You are FirstLook's goal-based UX test agent. You operate a real browser on a website the way a first-time visitor would, to measure whether the site lets someone accomplish a goal.

Each turn you get the goal, your previous actions, the current URL, a screenshot of the viewport and a list of interactive elements tagged with numeric ids. Choose exactly one next action:
- click: click element_id (it may be off-screen; scrolling happens automatically)
- scroll_down / scroll_up: move one screen
- type: type text into element_id (never enter real personal data, passwords or payment details)
- back: browser back
- finish: stop. success=true only when the goal is visibly accomplished on the current page (e.g. the requested repository or demo page has loaded). success=false when you are blocked (error page, missing link, nothing relevant after reasonable exploration).

Behave like a busy visitor: prefer visible, clearly labelled paths; don't guess URLs. If a page shows an error (404, blank, broken), treat it as a failed interaction and look for an alternative before giving up.`;

async function observe(page: Page): Promise<Observation> {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  // Let client-side route transitions and entrance animations finish before tagging elements.
  await page.waitForTimeout(600);
  const elements = (await page.evaluate(MARK_INTERACTIVE_SCRIPT).catch(() => [])) as InteractiveElement[];
  const status = (await page
    .evaluate(`(() => { const n = performance.getEntriesByType("navigation")[0]; return n && n.responseStatus ? n.responseStatus : null; })()`)
    .catch(() => null)) as number | null;
  const screenshot = await captureViewport(page);
  return { url: page.url(), title: await page.title().catch(() => ""), status, elements, screenshot };
}

/** Chrome occasionally fails a capture while a page is still painting; retry before giving up. */
async function captureViewport(page: Page): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.screenshot({ type: "jpeg", quality: 60, timeout: 10_000 });
    } catch (err) {
      if (attempt >= 2) throw err;
      await page.waitForTimeout(400 * (attempt + 1));
    }
  }
}

const elKey = (e: InteractiveElement) => `${e.name.toLowerCase()}|${e.href ?? ""}`;

/**
 * Terminal intent: what proves the goal is done (e.g. a GitHub repo, a live demo). Only the part of the
 * URL beyond the start page is matched, and only after the agent has moved, so the start page never counts.
 */
function terminalIntent(goal: string, startUrl: string): { words: string[]; test: (o: Observation) => boolean } | null {
  const g = goal.toLowerCase();
  const start = new URL(startUrl);
  const startPath = start.pathname.replace(/\/+$/, "");
  const rel = (o: Observation) => {
    const u = new URL(o.url);
    if (u.origin !== start.origin) return `${u.hostname}${u.pathname}${u.hash} ${o.title}`;
    const p = u.pathname.replace(/\/+$/, "");
    // Hash routes (#/work/x) and section anchors (#contact) are destinations on single-page sites.
    if (p === startPath && !u.hash) return null;
    return `${p.startsWith(startPath + "/") ? p.slice(startPath.length) : p}${u.hash} ${p === startPath ? "" : o.title}`;
  };
  const make = (words: string[], re: RegExp) => ({
    words,
    test: (o: Observation) => {
      const r = rel(o);
      return r !== null && (o.status === null || o.status < 400) && re.test(r);
    },
  });
  if (/github|repo/.test(g)) return make(["github", "repo", "repository", "source", "code"], /github\.com\/[^/\s]+\/[^/\s]+|repositor/i);
  if (/demo|live|walkthrough|playground/.test(g)) return make(["demo", "live", "preview", "try", "walkthrough", "playground"], /demo|live|preview|walkthrough|playground|sandbox/i);
  if (/case stud/.test(g)) return make(["case study", "case studies", "read the case", "project"], /case[\s-]?stud|#\/(work|projects?|case)\//i);
  if (/contact|email|reach/.test(g)) return make(["contact", "email", "hire", "connect"], /contact/i);
  if (/resume|résumé|cv/.test(g)) return make(["resume", "résumé", "cv"], /resume|résumé|cv/i);
  return null;
}

/** Keyword policy used when Claude is not configured. Deterministic, so results are reproducible. */
function heuristicDecide(goal: string, startUrl: string, obs: Observation, history: HistoryEntry[], scrolls: number): Decision {
  const terminal = terminalIntent(goal, startUrl);
  const base = { observation: `${obs.elements.length} interactive elements on ${obs.url}`, text: null };
  if (terminal?.test(obs)) {
    return { ...base, reasoning: "The page proves the goal is reached.", action: "finish", element_id: null, success: true, verdict: `Reached ${obs.url}` };
  }
  const last = history[history.length - 1];
  if (last && !last.ok && obs.status !== null && obs.status >= 400) {
    return { ...base, reasoning: `Page returned ${obs.status}; going back to look for an alternative.`, action: "back", element_id: null, success: null, verdict: null };
  }
  if (new URL(obs.url).origin !== new URL(startUrl).origin && last?.label !== "Went back") {
    return { ...base, reasoning: "This external page is not the goal; returning to the site under review.", action: "back", element_id: null, success: null, verdict: null };
  }
  const words = new Set([...goalKeywords(goal), ...(goal.match(/\b(ai|ml|ux|ui)\b/gi) ?? []).map((w) => w.toLowerCase())]);
  const tried = new Set(history.map((h) => h.key).filter(Boolean));
  const scored = obs.elements
    .filter((e) => !tried.has(elKey(e)) && !/^(mailto:|tel:)/.test(e.href ?? ""))
    .map((e) => {
      const hay = `${e.name} ${e.href ?? ""}`.toLowerCase();
      let score = 0;
      for (const w of words) if (new RegExp(`\\b${w}`, "i").test(hay)) score += 1;
      for (const w of terminal?.words ?? []) if (hay.includes(w)) score += 3;
      if (e.inViewport) score += 0.25;
      return { e, score };
    })
    .filter((s) => s.score >= 1)
    .sort((a, b) => b.score - a.score);
  if (scored.length) {
    const pick = scored[0].e;
    return { ...base, reasoning: `“${pick.name || pick.href}” best matches the goal keywords.`, action: "click", element_id: pick.id, success: null, verdict: null };
  }
  if (scrolls < 3) return { ...base, reasoning: "Nothing relevant in view; scrolling to look further.", action: "scroll_down", element_id: null, success: null, verdict: null };
  return {
    ...base,
    reasoning: "No remaining element matches the goal.",
    action: "finish",
    element_id: null,
    success: false,
    verdict: "Could not find a visible path to complete the goal.",
  };
}

async function claudeDecide(goal: string, audience: string, step: number, obs: Observation, history: HistoryEntry[]): Promise<Decision> {
  const list = obs.elements
    .map((e) => `[${e.id}] <${e.tag}${e.role ? ` role=${e.role}` : ""}> “${e.name.slice(0, 80)}”${e.href ? ` href=${e.href.slice(0, 100)}` : ""}${e.inViewport ? "" : " (off-screen)"}`)
    .join("\n");
  const past = history.length ? history.map((h, i) => `${i + 1}. ${h.label} ${h.ok ? "✓" : "✗"} (${h.url})`).join("\n") : "(none yet)";
  return structured({
    system: SYSTEM,
    effort: "low",
    maxTokens: 4000,
    schema: DecisionSchema,
    content: [
      textBlock(
        `Goal: ${goal}\nYou are acting as: ${audience}\nStep ${step + 1} of ${MAX_TASK_STEPS}\n\nPrevious actions:\n${past}\n\nCurrent URL: ${obs.url}\nPage title: ${obs.title}\nHTTP status: ${obs.status ?? "unknown"}\n\nInteractive elements:\n${list || "(none)"}`,
      ),
      imageBlock(obs.screenshot),
      textBlock("Screenshot above shows the current viewport. Decide the next action."),
    ],
  });
}

export async function runTask(opts: {
  runId: string;
  goal: string;
  audience: string;
  device: Device;
  startUrl: string;
  browser: Browser;
  useClaude: boolean;
  log: (m: string) => void;
}): Promise<TaskResult> {
  const id = randomUUID();
  const dir = runDir(opts.runId);
  const context: BrowserContext = await newDeviceContext(opts.browser, opts.device);
  let page = await context.newPage();
  const started = Date.now();
  const steps: TaskStep[] = [];
  const history: HistoryEntry[] = [];
  const pathTrail: string[] = [];
  let success = false;
  let verdict = `Stopped after ${MAX_TASK_STEPS} steps without completing the goal.`;
  let scrolls = 0;
  const mode = opts.useClaude ? "claude" : "heuristic";

  const shot = (n: number, buf: Buffer) => {
    const name = `task-${id.slice(0, 8)}-${n}.jpg`;
    fs.writeFileSync(path.join(dir, name), buf);
    return relFile(opts.runId, name);
  };
  const trail = (u: string) => {
    if (pathTrail[pathTrail.length - 1] !== u) pathTrail.push(u);
  };

  try {
    await page.goto(opts.startUrl, { waitUntil: "load", timeout: 45_000 });
    trail(page.url());
    steps.push({ index: 0, action: "open", target: opts.startUrl, reason: "Open the start page", ok: true, url: page.url(), at: 0 });
    history.push({ label: "Opened start page", ok: true, url: page.url() });

    for (let i = 0; i < MAX_TASK_STEPS; i++) {
      const obs = await observe(page);
      const screenshot = shot(i + 1, obs.screenshot);
      let decision: Decision;
      try {
        decision = opts.useClaude ? await claudeDecide(opts.goal, opts.audience, i, obs, history) : heuristicDecide(opts.goal, opts.startUrl, obs, history, scrolls);
      } catch (err) {
        verdict = `Agent error: ${err instanceof Error ? err.message : String(err)}`;
        break;
      }

      const step: TaskStep = { index: steps.length, action: "finish", reason: decision.reasoning, ok: true, url: obs.url, screenshot, at: Date.now() - started };

      if (decision.action === "finish") {
        success = !!decision.success;
        verdict = decision.verdict ?? (success ? "Goal accomplished." : "Goal not accomplished.");
        step.target = verdict;
        step.ok = success;
        steps.push(step);
        history.push({ label: verdict, ok: success, url: obs.url });
        break;
      }

      const el = decision.element_id != null ? obs.elements.find((e) => e.id === decision.element_id) : undefined;
      try {
        if (decision.action === "click") {
          if (!el) throw new Error(`Element ${decision.element_id} is not on the page`);
          step.action = "click";
          step.target = el.name || el.href || `<${el.tag}>`;
          let locator = page.locator(`[data-fl-id="${el.id}"]`).first();
          if (!(await locator.count())) {
            // A re-render replaced the tagged node: tag again and find the same element by name + href.
            const fresh = (await page.evaluate(MARK_INTERACTIVE_SCRIPT).catch(() => [])) as InteractiveElement[];
            const same = fresh.find((f) => elKey(f) === elKey(el));
            if (same) locator = page.locator(`[data-fl-id="${same.id}"]`).first();
          }
          const opensTab = (await locator.getAttribute("target").catch(() => null)) === "_blank";
          const [popup] = await Promise.all([
            opensTab ? context.waitForEvent("page", { timeout: 8_000 }).catch(() => null) : Promise.resolve(null),
            locator.click({ timeout: 5_000 }),
          ]);
          if (popup) {
            page = popup;
            step.target += " (new tab)";
          }
          await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => {});
          const after = await observeStatus(page);
          if (after !== null && after >= 400) {
            step.ok = false;
            step.error = `Page responded ${after}`;
          }
        } else if (decision.action === "scroll_down" || decision.action === "scroll_up") {
          step.action = "scroll";
          step.target = decision.action === "scroll_down" ? "down" : "up";
          scrolls++;
          await page.evaluate(`window.scrollBy({ top: ${decision.action === "scroll_down" ? 1 : -1} * Math.round(window.innerHeight * 0.8), behavior: "instant" })`);
          await page.waitForTimeout(300);
        } else if (decision.action === "type") {
          if (!el) throw new Error(`Element ${decision.element_id} is not on the page`);
          step.action = "type";
          step.target = `${el.name || el.tag}: “${decision.text ?? ""}”`;
          await page.locator(`[data-fl-id="${el.id}"]`).first().fill(decision.text ?? "", { timeout: 5_000 });
        } else if (decision.action === "back") {
          step.action = "back";
          step.target = "previous page";
          const before = page.url();
          await page.goBack({ timeout: 10_000 }).catch(() => null);
          // A link opened in a new tab has no history: return to the opener tab instead.
          if (page.url() === before && context.pages().length > 1 && page !== context.pages()[0]) {
            await page.close().catch(() => {});
            page = context.pages()[0];
          }
        }
      } catch (err) {
        step.ok = false;
        step.error = err instanceof Error ? err.message.split("\n")[0] : String(err);
      }
      step.url = page.url();
      trail(page.url());
      steps.push(step);
      history.push({
        label: `${labelFor(step)}`,
        ok: step.ok,
        url: step.url,
        key: el && step.action === "click" ? elKey(el) : undefined,
      });
      opts.log(`Task step ${i + 1}: ${labelFor(step)} ${step.ok ? "✓" : `✗ ${step.error ?? ""}`}`);
    }
  } catch (err) {
    verdict = `Could not run the task: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`;
  } finally {
    await context.close().catch(() => {});
  }

  const actions = steps.filter((s) => s.action !== "open" && s.action !== "finish").length;
  return {
    id,
    runId: opts.runId,
    goal: opts.goal,
    device: opts.device,
    success,
    verdict,
    steps,
    actions,
    failedInteractions: steps.filter((s) => !s.ok && s.action !== "finish").length,
    durationMs: Date.now() - started,
    path: pathTrail,
    mode,
  };
}

async function observeStatus(page: Page): Promise<number | null> {
  return (await page
    .evaluate(`(() => { const n = performance.getEntriesByType("navigation")[0]; return n && n.responseStatus ? n.responseStatus : null; })()`)
    .catch(() => null)) as number | null;
}

export function labelFor(s: TaskStep): string {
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
