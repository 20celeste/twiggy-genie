import { GoogleGenAI, type FunctionDeclaration, Type } from "@google/genai";
import { env } from "../env";

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Preserved for Gemini 3.x thinking models when echoing functionCall parts back. */
  thoughtSignature?: string;
}

export interface LlmMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface LlmTurnResult {
  text: string;
  toolCalls: LlmToolCall[];
  inputTokens: number;
  outputTokens: number;
  model: string;
  provider: string;
}

export interface LlmAdapter {
  provider: string;
  model: string;
  generateTurn(params: {
    systemPrompt: string;
    messages: LlmMessage[];
    tools: LlmToolDefinition[];
  }): Promise<LlmTurnResult>;
}

function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const t = String(schema.type ?? "object").toLowerCase();
  const typeMap: Record<string, Type> = {
    object: Type.OBJECT,
    string: Type.STRING,
    number: Type.NUMBER,
    integer: Type.INTEGER,
    boolean: Type.BOOLEAN,
    array: Type.ARRAY,
  };
  const out: Record<string, unknown> = {
    type: typeMap[t] ?? Type.OBJECT,
  };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.enum;
  if (schema.properties && typeof schema.properties === "object") {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(
      schema.properties as Record<string, Record<string, unknown>>
    )) {
      props[k] = toGeminiSchema(v);
    }
    if (Object.keys(props).length > 0) {
      out.properties = props;
    }
  }
  if (schema.items && typeof schema.items === "object") {
    out.items = toGeminiSchema(schema.items as Record<string, unknown>);
  }
  if (Array.isArray(schema.required)) out.required = schema.required;
  return out;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(err: unknown): number | null {
  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const matchSec = msg.match(/retry in\s+([0-9.]+)s/i);
  if (matchSec) {
    return Math.min(65_000, Math.ceil(Number(matchSec[1]) * 1000) + 1500);
  }
  const matchJson = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (matchJson) {
    return Math.min(65_000, Number(matchJson[1]) * 1000 + 1500);
  }
  return null;
}

function isRetryableGeminiError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 429 || status === 503) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /RESOURCE_EXHAUSTED|429|UNAVAILABLE|503/i.test(msg);
}

export function createGeminiAdapter(): LlmAdapter {
  const apiKey = env.geminiApiKey();
  const model = env.geminiModel();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  const ai = new GoogleGenAI({ apiKey });

  return {
    provider: "gemini",
    model,
    async generateTurn({ systemPrompt, messages, tools }) {
      const contents: Array<{
        role: "user" | "model";
        parts: Array<Record<string, unknown>>;
      }> = [];

      for (const m of messages) {
        if (m.role === "user") {
          contents.push({ role: "user", parts: [{ text: m.content }] });
        } else if (m.role === "assistant") {
          const parts: Array<Record<string, unknown>> = [];
          if (m.content) parts.push({ text: m.content });
          if (m.toolCalls?.length) {
            for (const tc of m.toolCalls) {
              const part: Record<string, unknown> = {
                functionCall: { name: tc.name, args: tc.args },
              };
              if (tc.thoughtSignature) {
                part.thoughtSignature = tc.thoughtSignature;
              }
              parts.push(part);
            }
          }
          if (parts.length > 0) contents.push({ role: "model", parts });
        } else if (m.role === "tool") {
          let parsed: unknown = {};
          try {
            parsed = JSON.parse(m.content);
          } catch {
            parsed = { result: m.content };
          }
          const responsePart: Record<string, unknown> = {
            functionResponse: {
              name: m.toolName ?? "tool",
              response: { output: parsed },
            },
          };
          // Group consecutive tool responses into a single user turn (required by Gemini)
          const prev = contents[contents.length - 1];
          if (
            prev &&
            prev.role === "user" &&
            prev.parts.every((p) => "functionResponse" in p)
          ) {
            prev.parts.push(responsePart);
          } else {
            contents.push({
              role: "user",
              parts: [responsePart],
            });
          }
        }
      }

      const functionDeclarations: FunctionDeclaration[] = tools.map((t) => {
        const rawProps = t.parameters.properties as
          | Record<string, unknown>
          | undefined;
        const hasProps = Boolean(rawProps && Object.keys(rawProps).length > 0);
        const decl: FunctionDeclaration = {
          name: t.name,
          description: t.description,
        };
        // Gemini rejects Type.OBJECT schemas with empty properties: {}
        if (hasProps) {
          decl.parameters = toGeminiSchema(
            t.parameters
          ) as unknown as FunctionDeclaration["parameters"];
        }
        return decl;
      });

      let response;
      const maxRetries = 5;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          response = await ai.models.generateContent({
            model,
            contents: contents as unknown as string,
            config: {
              systemInstruction: systemPrompt,
              temperature: 0.2,
              tools: [{ functionDeclarations }],
            },
          });
          break;
        } catch (err) {
          if (attempt < maxRetries && isRetryableGeminiError(err)) {
            const waitMs =
              parseRetryDelayMs(err) ?? Math.min(60_000, 12_000 * (attempt + 1));
            console.warn(
              `[gemini] Rate limit/transient error (attempt ${attempt + 1}/${maxRetries}). Retrying in ${Math.round(waitMs / 1000)}s...`
            );
            await sleep(waitMs);
            continue;
          }
          throw err;
        }
      }
      if (!response) {
        throw new Error("Gemini returned no response after retries.");
      }

      const candidate = response.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      let text = "";
      const toolCalls: LlmToolCall[] = [];
      for (const part of parts) {
        if (part.text) text += part.text;
        if (part.functionCall?.name) {
          const sig = (part as { thoughtSignature?: string }).thoughtSignature;
          toolCalls.push({
            id: `tc_${Date.now()}_${toolCalls.length}`,
            name: part.functionCall.name,
            args: (part.functionCall.args ?? {}) as Record<string, unknown>,
            ...(sig ? { thoughtSignature: sig } : {}),
          });
        }
      }

      const usage = response.usageMetadata;
      return {
        text: text.trim(),
        toolCalls,
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        model,
        provider: "gemini",
      };
    },
  };
}

export function createOpenAiAdapter(): LlmAdapter {
  const apiKey = env.openaiApiKey();
  const baseUrl = env.openaiBaseUrl();
  const model = env.openaiModel();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");

  return {
    provider: "openai",
    model,
    async generateTurn({ systemPrompt, messages, tools }) {
      const apiMessages: Array<Record<string, unknown>> = [
        { role: "system", content: systemPrompt },
      ];
      for (const m of messages) {
        if (m.role === "user") {
          apiMessages.push({ role: "user", content: m.content });
        } else if (m.role === "assistant") {
          apiMessages.push({
            role: "assistant",
            content: m.content || null,
            ...(m.toolCalls?.length
              ? {
                  tool_calls: m.toolCalls.map((tc) => ({
                    id: tc.id,
                    type: "function",
                    function: {
                      name: tc.name,
                      arguments: JSON.stringify(tc.args),
                    },
                  })),
                }
              : {}),
          });
        } else if (m.role === "tool") {
          apiMessages.push({
            role: "tool",
            tool_call_id: m.toolCallId ?? "tc_0",
            content: m.content,
          });
        }
      }

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: apiMessages,
          tools: tools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenAI API error ${res.status}: ${body.slice(0, 300)}`);
      }
      const data = await res.json();
      const choice = data.choices?.[0]?.message;
      const toolCalls: LlmToolCall[] = (choice?.tool_calls ?? []).map(
        (tc: { id: string; function: { name: string; arguments: string } }) => ({
          id: tc.id,
          name: tc.function.name,
          args: JSON.parse(tc.function.arguments || "{}"),
        })
      );
      return {
        text: String(choice?.content ?? "").trim(),
        toolCalls,
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
        model,
        provider: "openai",
      };
    },
  };
}

export function createAnthropicAdapter(): LlmAdapter {
  const apiKey = env.anthropicApiKey();
  const model = env.anthropicModel();
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured.");

  return {
    provider: "anthropic",
    model,
    async generateTurn({ systemPrompt, messages, tools }) {
      const apiMessages: Array<Record<string, unknown>> = [];
      for (const m of messages) {
        if (m.role === "user") {
          apiMessages.push({ role: "user", content: m.content });
        } else if (m.role === "assistant") {
          const content: Array<Record<string, unknown>> = [];
          if (m.content) content.push({ type: "text", text: m.content });
          for (const tc of m.toolCalls ?? []) {
            content.push({
              type: "tool_use",
              id: tc.id,
              name: tc.name,
              input: tc.args,
            });
          }
          apiMessages.push({ role: "assistant", content });
        } else if (m.role === "tool") {
          apiMessages.push({
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: m.toolCallId ?? "tc_0",
                content: m.content,
              },
            ],
          });
        }
      }

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: systemPrompt,
          messages: apiMessages,
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters,
          })),
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(
          `Anthropic API error ${res.status}: ${body.slice(0, 300)}`
        );
      }
      const data = await res.json();
      let text = "";
      const toolCalls: LlmToolCall[] = [];
      for (const block of data.content ?? []) {
        if (block.type === "text") text += block.text;
        if (block.type === "tool_use") {
          toolCalls.push({
            id: block.id,
            name: block.name,
            args: block.input ?? {},
          });
        }
      }
      return {
        text: text.trim(),
        toolCalls,
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
        model,
        provider: "anthropic",
      };
    },
  };
}

export function getDefaultLlmAdapter(): LlmAdapter {
  const provider = env.llmProvider();
  if (provider === "openai") return createOpenAiAdapter();
  if (provider === "anthropic") return createAnthropicAdapter();
  return createGeminiAdapter();
}
