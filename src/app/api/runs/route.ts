import type { NextRequest } from "next/server";
import { z } from "zod";
import { issues, runs } from "@/lib/db";
import { startRun } from "@/lib/agent/pipeline";
import { LocalPathError, openLocalSite } from "@/lib/local-site";
import { ReviewInputSchema, ReviewRequestSchema, siteLabel } from "@/lib/types";

export async function GET() {
  return Response.json(
    runs.list(40).map((r) => {
      const found = issues.list(r.id);
      return {
        id: r.id,
        url: siteLabel(r.input),
        local: !!r.input.localPath,
        status: r.status,
        createdAt: r.createdAt,
        devices: r.input.devices,
        issueCount: found.length,
        highCount: found.filter((i) => i.severity === "high").length,
      };
    }),
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const request = ReviewRequestSchema.safeParse(body);
  if (!request.success) return Response.json({ error: z.prettifyError(request.error) }, { status: 400 });

  let { url, localPath } = request.data;
  if (localPath) {
    try {
      const site = await openLocalSite(localPath);
      url = site.url;
      localPath = site.input;
    } catch (err) {
      if (err instanceof LocalPathError) return Response.json({ error: err.message }, { status: 400 });
      throw err;
    }
  }
  const parsed = ReviewInputSchema.safeParse({ ...request.data, url, localPath });
  if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const run = startRun(parsed.data);
  return Response.json({ id: run.id }, { status: 201 });
}
