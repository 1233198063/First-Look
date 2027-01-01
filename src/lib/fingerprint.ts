import type { Category } from "./types";

/** Strips volatile parts (nth-child indexes, hashed class names) so the same element matches across runs. */
export function normalizeSelector(selector: string): string {
  return selector
    .replace(/:nth-(child|of-type)\(\d+\)/g, "")
    .replace(/\.[a-zA-Z_-]*[0-9a-f]{5,}[a-zA-Z0-9_-]*/g, "")
    .replace(/\s*>\s*/g, ">")
    .trim();
}

export function issueFingerprint(parts: { category: Category; rule: string; pageKey: string; selector?: string; extra?: string }): string {
  return [parts.category, parts.rule, parts.pageKey, parts.selector ? normalizeSelector(parts.selector) : "", parts.extra ?? ""].join("|");
}
