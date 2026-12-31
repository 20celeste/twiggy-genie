// Approximate per-1M token pricing (USD) for honest M6 eval cost estimates
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.1, output: 0.4 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.0-flash": { input: 0.1, output: 0.4 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "claude-3-5-sonnet-latest": { input: 3.0, output: 15.0 },
};

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing = MODEL_PRICING[model] ?? { input: 0.15, output: 0.6 };
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.input +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.output;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
