import { randomUUID } from "node:crypto";
import { issueFingerprint } from "../../fingerprint";
import type { Device, Issue, IssueTarget } from "../../types";

/** Page-level rules that aggregate many elements: identity is the rule on that page, not its first element. */
const PAGE_LEVEL = /^(responsive\/(tap-target|small-text|viewport-meta|page-scroll-x)|consistency\/|hierarchy\/|usability\/generic-link-text)/;

export type IssueDraft = Omit<Issue, "id" | "runId" | "fingerprint"> & { fingerprintExtra?: string };

export function makeIssue(runId: string, d: IssueDraft): Issue {
  const { fingerprintExtra, ...rest } = d;
  return {
    ...rest,
    id: randomUUID(),
    runId,
    fingerprint: issueFingerprint({
      category: d.category,
      rule: d.rule,
      pageKey: d.pageKey,
      selector: PAGE_LEVEL.test(d.rule) ? undefined : d.targets[0]?.selector,
      extra: fingerprintExtra,
    }),
  };
}

export function target(selector: string, label: string, device: Device, box: IssueTarget["boxes"][Device], css?: Record<string, string>): IssueTarget {
  return { selector, label, boxes: box ? { [device]: box } : {}, css };
}

const SEV_RANK = { high: 3, medium: 2, low: 1 } as const;

/** Merges per-device duplicates (same fingerprint) into one issue listing every affected device. */
export function mergeAcrossDevices(list: Issue[]): Issue[] {
  const byFp = new Map<string, Issue>();
  for (const issue of list) {
    const existing = byFp.get(issue.fingerprint);
    if (!existing) {
      byFp.set(issue.fingerprint, { ...issue, devices: [...issue.devices], targets: issue.targets.map((t) => ({ ...t, boxes: { ...t.boxes } })) });
      continue;
    }
    for (const d of issue.devices) if (!existing.devices.includes(d)) existing.devices.push(d);
    if (SEV_RANK[issue.severity] > SEV_RANK[existing.severity]) existing.severity = issue.severity;
    for (const ev of issue.evidence) if (!existing.evidence.includes(ev)) existing.evidence.push(ev);
    for (const t of issue.targets) {
      const match = existing.targets.find((e) => e.selector === t.selector);
      if (match) Object.assign(match.boxes, t.boxes);
      else existing.targets.push({ ...t, boxes: { ...t.boxes } });
    }
  }
  return [...byFp.values()];
}

export const px = (n: number) => `${Math.round(n)}px`;
