import fs from "node:fs/promises";
import type { NextRequest } from "next/server";
import { demoFile, getDemoVersion } from "@/lib/demo";

const NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>404 — Page not found</title></head><body style="font-family:system-ui;padding:48px"><h1>404</h1><p>This page could not be found.</p><p><a href="/demo/portfolio">Back to portfolio</a></p></body></html>`;

// Serves the demo portfolio used to try FirstLook. The active version (v1 = flawed, v2 = fixed)
// is toggled from the home page so the same URL can be reviewed before and after "fixing" it.
export async function GET(_req: NextRequest, ctx: RouteContext<"/demo/portfolio/[[...slug]]">) {
  const { slug } = await ctx.params;
  const file = demoFile(slug ?? [], getDemoVersion());
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
  if (!file) return new Response(NOT_FOUND, { status: 404, headers });
  return new Response(await fs.readFile(file, "utf8"), { headers });
}
