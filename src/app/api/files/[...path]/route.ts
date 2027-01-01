import fs from "node:fs/promises";
import type { NextRequest } from "next/server";
import { absFile } from "@/lib/db";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/files/[...path]">) {
  const { path } = await ctx.params;
  const rel = path.join("/");
  const abs = absFile(rel);
  const type = TYPES[rel.split(".").pop()?.toLowerCase() ?? ""];
  if (!abs || !type) return new Response("Not found", { status: 404 });
  try {
    const data = await fs.readFile(abs);
    return new Response(new Uint8Array(data), { headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
