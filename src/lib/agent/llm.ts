import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

export const MODEL = process.env.FIRSTLOOK_MODEL || "claude-opus-5";

/**
 * `auto` (default) enables Claude when an API key or auth token is present.
 * Every check that does not need judgement still runs without it.
 */
export function llmEnabled(): boolean {
  const mode = (process.env.FIRSTLOOK_LLM ?? "auto").toLowerCase();
  if (mode === "off") return false;
  if (mode === "on") return true;
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

// Server-side refusal fallback; switched off for the process if the account rejects the beta.
let fallbacksSupported = true;

export type ContentBlock = Anthropic.Beta.BetaContentBlockParam;

export const imageBlock = (jpeg: Buffer): ContentBlock => ({
  type: "image",
  source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") },
});

export const textBlock = (text: string): ContentBlock => ({ type: "text", text });

export class LlmRefusalError extends Error {}

/** One structured-output request; returns the parsed, schema-validated object. */
export async function structured<S extends z.ZodType>(opts: {
  system: string;
  content: ContentBlock[];
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}): Promise<z.infer<S>> {
  const request = (withFallbacks: boolean) =>
    getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      ...(withFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      thinking: { type: "adaptive" },
      output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
      system: opts.system,
      messages: [{ role: "user", content: opts.content }],
    });

  let res;
  try {
    res = await request(fallbacksSupported);
  } catch (err) {
    if (fallbacksSupported && err instanceof Anthropic.BadRequestError && /fallback/i.test(err.message)) {
      fallbacksSupported = false;
      res = await request(false);
    } else {
      throw err;
    }
  }

  if (res.stop_reason === "refusal") throw new LlmRefusalError(res.stop_details && "explanation" in res.stop_details && res.stop_details.explanation ? res.stop_details.explanation : "Request declined");
  if (res.stop_reason === "max_tokens") throw new Error("Claude response was cut off (max_tokens)");
  if (!res.parsed_output) throw new Error("Claude returned no structured output");
  return res.parsed_output as z.infer<S>;
}

export function describeLlmError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Claude API key was rejected";
  if (err instanceof Anthropic.RateLimitError) return "Claude API rate limit reached";
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status}: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}
