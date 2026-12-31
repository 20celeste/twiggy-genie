export type LlmProviderName = "gemini" | "openai" | "anthropic";

export const env = {
  databaseUrl: () => process.env.DATABASE_URL || "file:./local/twiggy.db",
  databaseAuthToken: () => process.env.DATABASE_AUTH_TOKEN || undefined,
  sessionSecret: () =>
    process.env.SESSION_SECRET ||
    "dev-only-insecure-session-secret-change-in-production-000000",
  evalProvisionSecret: () => process.env.EVAL_PROVISION_SECRET || "",
  llmProvider: (): LlmProviderName => {
    const raw = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
    if (raw === "openai" || raw === "anthropic" || raw === "gemini") return raw;
    return "gemini";
  },
  geminiApiKey: () => process.env.GEMINI_API_KEY || "",
  geminiModel: () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  openaiApiKey: () => process.env.OPENAI_API_KEY || "",
  openaiBaseUrl: () =>
    (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
      /\/+$/,
      ""
    ),
  openaiModel: () => process.env.OPENAI_MODEL || "gpt-4o-mini",
  anthropicApiKey: () => process.env.ANTHROPIC_API_KEY || "",
  anthropicModel: () =>
    process.env.ANTHROPIC_MODEL || "claude-3-5-sonnet-latest",
  publicAppUrl: () =>
    (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
      /\/+$/,
      ""
    ),
  orderSimulatorSpeed: () => {
    const n = Number(process.env.ORDER_SIMULATOR_SPEED ?? "4");
    return Number.isFinite(n) && n > 0 ? n : 4;
  },
};

export function hasConfiguredLlmKey(): boolean {
  const provider = env.llmProvider();
  if (provider === "gemini") return Boolean(env.geminiApiKey());
  if (provider === "openai") return Boolean(env.openaiApiKey());
  if (provider === "anthropic") return Boolean(env.anthropicApiKey());
  return false;
}
