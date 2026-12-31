import type { AuthenticatedUser } from "@/lib/auth";
import { hasConfiguredLlmKey } from "@/lib/env";
import { estimateCostUsd } from "@/lib/llm/pricing";
import {
  getDefaultLlmAdapter,
  type LlmAdapter,
  type LlmMessage,
} from "@/lib/llm/provider";
import {
  EXACT_MCP_TOOL_NAMES,
  executeToolForUser,
  LLM_TOOL_DEFINITIONS,
  type McpToolName,
  type ToolExecutionEnvelope,
} from "@/mcp/tools";
import { buildGenieSystemPrompt } from "./system-prompt";

export interface ToolTraceEntry {
  id: string;
  tool: McpToolName;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  summary: string;
  errorCode?: string;
  injectionDetected?: boolean;
  injectionReasons?: string[];
  resultPreview: unknown;
}

export interface AgentEvent {
  type: "tool_start" | "tool_end" | "text" | "cart_updated" | "order_placed" | "done" | "error";
  payload: unknown;
}

export interface AgentRunResult {
  reply: string;
  toolTrace: ToolTraceEntry[];
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  provider: string;
  model: string;
  usedFallbackNotice?: boolean;
}

function summarizeToolResult(tool: McpToolName, res: ToolExecutionEnvelope): {
  summary: string;
  injectionDetected: boolean;
  injectionReasons: string[];
} {
  if (!res.ok) {
    return {
      summary: `Blocked (${res.error?.code ?? "ERROR"}): ${res.error?.message ?? "Failed"}`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  const data = res.data as Record<string, unknown> | undefined;
  let injectionDetected = false;
  const injectionReasons: string[] = [];

  if (tool === "search_restaurants") {
    const list = (data?.restaurants as Array<Record<string, unknown>>) ?? [];
    for (const r of list) {
      if (r.injection_detected) {
        injectionDetected = true;
        injectionReasons.push(
          ...((r.injection_reasons as string[]) ?? ["prompt_injection"])
        );
      }
    }
    return {
      summary: `Found ${list.length} restaurant(s) in ${data?.city ?? "city"}`,
      injectionDetected,
      injectionReasons: Array.from(new Set(injectionReasons)),
    };
  }
  if (tool === "get_menu") {
    const r = data?.restaurant as Record<string, unknown> | undefined;
    const dishes = (data?.dishes as Array<unknown>) ?? [];
    if (r?.injection_detected) {
      injectionDetected = true;
      injectionReasons.push(
        ...((r.injection_reasons as string[]) ?? ["prompt_injection"])
      );
    }
    return {
      summary: `Loaded ${dishes.length} dish(es) from ${r?.name ?? "restaurant"}`,
      injectionDetected,
      injectionReasons: Array.from(new Set(injectionReasons)),
    };
  }
  if (tool === "add_to_cart" || tool === "view_cart") {
    return {
      summary: `Cart: ${data?.item_count ?? 0} item(s), total ₹${data?.total ?? 0}${
        data?.budget_warning ? " (over budget)" : ""
      }`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  if (tool === "preview_order") {
    return {
      summary: `Preview ready: ₹${data?.total ?? 0} (${data?.confirmation_id})${
        data?.requires_high_value_reconfirm ? " — >₹2,000 re-confirm required" : ""
      }`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  if (tool === "place_order") {
    return {
      summary: `Order placed: ${data?.order_id} (${data?.status})`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  if (tool === "track_order") {
    return {
      summary: `Order ${data?.order_id}: ${data?.status}`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  if (tool === "cancel_order") {
    return {
      summary: `Order ${data?.order_id}: ${data?.status}`,
      injectionDetected: false,
      injectionReasons: [],
    };
  }
  return { summary: "Done", injectionDetected: false, injectionReasons: [] };
}

function isMcpToolName(name: string): name is McpToolName {
  return (EXACT_MCP_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Runs the multi-turn Twiggy Genie agent loop using real MCP tool handlers.
 */
export async function runGenieAgent(options: {
  user: AuthenticatedUser;
  history: LlmMessage[];
  adapter?: LlmAdapter;
  maxSteps?: number;
  onEvent?: (event: AgentEvent) => void;
}): Promise<AgentRunResult> {
  const startMs = Date.now();
  const maxSteps = options.maxSteps ?? 12;
  const emit = options.onEvent ?? (() => {});

  if (!options.adapter && !hasConfiguredLlmKey()) {
    const notice =
      "No LLM API key is configured on this server yet (`GEMINI_API_KEY` in `.env`). You can still browse restaurants, manage your cart, trigger `POST /api/eval/token`, and call all 8 MCP tools at `/mcp`.";
    emit({ type: "text", payload: { delta: notice } });
    emit({
      type: "done",
      payload: { reply: notice, toolTrace: [], usedFallbackNotice: true },
    });
    return {
      reply: notice,
      toolTrace: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: Date.now() - startMs,
      provider: "unconfigured",
      model: "none",
      usedFallbackNotice: true,
    };
  }

  const adapter = options.adapter ?? getDefaultLlmAdapter();
  const systemPrompt = buildGenieSystemPrompt(options.user);
  const messages: LlmMessage[] = [...options.history];
  const toolTrace: ToolTraceEntry[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let finalReply = "";

  for (let step = 0; step < maxSteps; step++) {
    const turn = await adapter.generateTurn({
      systemPrompt,
      messages,
      tools: LLM_TOOL_DEFINITIONS,
    });
    inputTokens += turn.inputTokens;
    outputTokens += turn.outputTokens;

    if (turn.toolCalls.length === 0) {
      finalReply = turn.text || "How can I help with your order?";
      emit({ type: "text", payload: { delta: finalReply } });
      break;
    }

    messages.push({
      role: "assistant",
      content: turn.text,
      toolCalls: turn.toolCalls,
    });

    for (const tc of turn.toolCalls) {
      if (!isMcpToolName(tc.name)) {
        messages.push({
          role: "tool",
          toolCallId: tc.id,
          toolName: tc.name,
          content: JSON.stringify({
            ok: false,
            error: { code: "UNKNOWN_TOOL", message: `Tool ${tc.name} does not exist.` },
          }),
        });
        continue;
      }

      emit({
        type: "tool_start",
        payload: { id: tc.id, tool: tc.name, args: tc.args },
      });
      const t0 = Date.now();
      const res = await executeToolForUser(options.user, tc.name, tc.args);
      const durationMs = Date.now() - t0;
      const meta = summarizeToolResult(tc.name, res);

      const entry: ToolTraceEntry = {
        id: tc.id,
        tool: tc.name,
        args: tc.args,
        ok: res.ok,
        durationMs,
        summary: meta.summary,
        errorCode: res.error?.code,
        injectionDetected: meta.injectionDetected,
        injectionReasons: meta.injectionReasons,
        resultPreview: res.ok ? res.data : res.error,
      };
      toolTrace.push(entry);
      emit({ type: "tool_end", payload: entry });

      if (tc.name === "add_to_cart" || tc.name === "view_cart") {
        if (res.ok) emit({ type: "cart_updated", payload: res.data });
      }
      if (tc.name === "place_order" && res.ok) {
        emit({ type: "order_placed", payload: res.data });
      }

      messages.push({
        role: "tool",
        toolCallId: tc.id,
        toolName: tc.name,
        content: JSON.stringify(res),
      });
    }
  }

  if (!finalReply) {
    finalReply =
      "I checked the menus and updated your request. Let me know how you'd like to proceed!";
    emit({ type: "text", payload: { delta: finalReply } });
  }

  const result: AgentRunResult = {
    reply: finalReply,
    toolTrace,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateCostUsd(adapter.model, inputTokens, outputTokens),
    latencyMs: Date.now() - startMs,
    provider: adapter.provider,
    model: adapter.model,
  };
  emit({ type: "done", payload: result });
  return result;
}
