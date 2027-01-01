import type { APIRequestContext } from "playwright";
import type { Device, Issue } from "../../types";
import type { DomSnapshot } from "../inpage";
import { makeIssue, target } from "./util";

const GENERIC = /^(click here|here|read more|more|link|learn more|this)$/i;

export interface LinkCheckResult {
  url: string;
  status: number | null;
  error?: string;
}

/**
 * 404/410/5xx and network failures count as broken. 401/403/405/429 and non-standard codes such as
 * LinkedIn's 999 are bot-blocking, not breakage.
 */
export const isBroken = (r: LinkCheckResult) => r.status === null || r.status === 404 || r.status === 410 || (r.status >= 500 && r.status < 600);

export async function checkUrl(request: APIRequestContext, url: string): Promise<LinkCheckResult> {
  try {
    let res = await request.fetch(url, { method: "HEAD", timeout: 10_000, maxRedirects: 5, failOnStatusCode: false });
    if (res.status() === 405 || res.status() === 403) {
      res = await request.fetch(url, { method: "GET", timeout: 10_000, maxRedirects: 5, failOnStatusCode: false });
    }
    return { url, status: res.status() };
  } catch (e) {
    return { url, status: null, error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
  }
}

export async function linkChecks(runId: string, pageKey: string, device: Device, snap: DomSnapshot, request: APIRequestContext): Promise<Issue[]> {
  const out: Issue[] = [];
  const anchors = snap.elements.filter((e) => e.tag === "a" && e.href && !/^(#|mailto:|tel:|javascript:)/i.test(e.href));
  const byUrl = new Map<string, typeof anchors>();
  for (const a of anchors) {
    let abs: string;
    try {
      abs = new URL(a.href!, snap.url).toString().replace(/#.*$/, "");
    } catch {
      continue;
    }
    byUrl.set(abs, [...(byUrl.get(abs) ?? []), a]);
  }
  const urls = [...byUrl.keys()].slice(0, 40);
  const results = await Promise.all(urls.map((u) => checkUrl(request, u)));
  for (const r of results) {
    if (!isBroken(r)) continue;
    const els = byUrl.get(r.url)!;
    const name = (els[0].name || els[0].text || r.url).slice(0, 50);
    out.push(
      makeIssue(runId, {
        pageKey, category: "usability", rule: "usability/broken-link", severity: "high", confidence: "verified",
        title: `The “${name}” link leads to a broken page${r.status ? ` (${r.status})` : ""}.`,
        description: `Users who click this link hit a dead end${r.error ? `: ${r.error}` : "."}`,
        suggestion: "Fix or remove the link. For project demos that are offline, link to a recorded walkthrough instead.",
        evidence: [`URL: ${r.url}`, `Response: ${r.status ?? "no response"}`, `Links pointing here: ${els.length}`],
        devices: [device],
        targets: els.slice(0, 4).map((e) => target(e.sel, e.label, device, e.box, { href: e.href! })),
        fingerprintExtra: new URL(r.url).pathname,
      }),
    );
  }

  const generic = anchors.filter((a) => GENERIC.test((a.name || a.text).trim()));
  if (generic.length) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "usability", rule: "usability/generic-link-text", severity: "low", confidence: "verified",
        title: `${generic.length} link${generic.length > 1 ? "s use" : " uses"} vague text like “click here” or “read more”.`,
        description: "Vague link text forces users (and screen-reader users scanning a links list) to read the surrounding context.",
        suggestion: "Describe the destination: “Read the Resume Analyzer case study” instead of “Read more”.",
        evidence: generic.slice(0, 5).map((a) => `${a.label}: “${(a.name || a.text).trim()}” → ${a.href}`),
        devices: [device],
        targets: generic.slice(0, 8).map((e) => target(e.sel, e.label, device, e.box)),
      }),
    );
  }
  return out;
}
