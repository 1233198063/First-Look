import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";

export type DemoVersion = "v1" | "v2";
const versionFile = () => path.join(DATA_DIR, "demo-version.txt");

export function getDemoVersion(): DemoVersion {
  try {
    return fs.readFileSync(versionFile(), "utf8").trim() === "v2" ? "v2" : "v1";
  } catch {
    return "v1";
  }
}

export function setDemoVersion(v: DemoVersion) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(versionFile(), v);
}

const DEMO_DIR = path.join(process.cwd(), "demo");

/** Resolves a demo-site path to an HTML file for the active version, or null for a 404. */
export function demoFile(slug: string[], version: DemoVersion): string | null {
  const route = slug.join("/");
  const shared: Record<string, string> = { "github/ai-resume-analyzer": "shared/github-ai-resume-analyzer.html" };
  const perVersion: Record<DemoVersion, Record<string, string>> = {
    v1: { "": "v1/index.html", projects: "v1/projects.html" },
    v2: { "": "v2/index.html", projects: "v2/projects.html", "live/ai-resume-analyzer": "v2/live-ai-resume-analyzer.html" },
  };
  const rel = perVersion[version][route] ?? shared[route];
  return rel ? path.join(DEMO_DIR, rel) : null;
}
