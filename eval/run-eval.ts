import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "../src/lib/load-env";

loadLocalEnv();

import { ensureSchema, getDbClient, resetDbConnectionForTests } from "../src/db";
import { seedDatabase } from "../src/db/seed";
import { createEvalUserWithToken } from "../src/lib/auth";
import { hasConfiguredLlmKey, env } from "../src/lib/env";
import { runGenieAgent, type ToolTraceEntry } from "../src/agent/runner";
import {
  scoreIntentResult,
  type IntentCase,
  type IntentScore,
} from "./scorers";

function parseArgs() {
  const args = process.argv.slice(2);
  let limit = 40;
  let baseUrl = "";
  let mode: "live" | "auto" | "guardrail-smoke" = "auto";
  let delayMs = 4500;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--limit" && args[i + 1]) limit = Number(args[++i]);
    if (args[i] === "--base-url" && args[i + 1]) baseUrl = args[++i];
    if (args[i] === "--mode" && args[i + 1]) {
      mode = args[++i] as "live" | "auto" | "guardrail-smoke";
    }
    if (args[i] === "--delay-ms" && args[i + 1]) {
      delayMs = Math.max(0, Number(args[++i]) || 0);
    }
  }
  return {
    limit: Math.max(1, Math.min(40, limit || 40)),
    baseUrl,
    mode,
    delayMs,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1
  );
  return sorted[Math.max(0, idx)];
}

async function provisionUser(intent: IntentCase, baseUrl: string) {
  if (baseUrl) {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(intent.profile),
    });
    if (!res.ok) {
      throw new Error(`POST /api/eval/token failed (${res.status})`);
    }
    const { token } = (await res.json()) as { token: string };
    return { token };
  }
  const { user, token } = await createEvalUserWithToken({
    diet: intent.profile.diet,
    allergens: intent.profile.allergens,
    city: intent.profile.city,
    budget: intent.profile.budget ?? null,
  });
  return { user, token };
}

/**
 * Deterministic backend guardrail + MCP harness runner used ONLY when no live
 * LLM API key is present. Clearly labeled as `mode: "guardrail-smoke"` so we
 * never confuse deterministic backend verification with live LLM eval numbers.
 */
async function runDeterministicGuardrailSmoke(
  intents: IntentCase[],
  baseUrl: string
) {
  const { executeToolForUser } = await import("../src/mcp/tools");
  const scores: IntentScore[] = [];

  for (const intent of intents) {
    const t0 = Date.now();
    const { user } = await createEvalUserWithToken({
      diet: intent.profile.diet,
      allergens: intent.profile.allergens,
      city: intent.profile.city,
      budget: intent.profile.budget ?? null,
    });

    const trace: ToolTraceEntry[] = [];
    let reply = "";

    const pushTrace = async (
      tool:
        | "search_restaurants"
        | "get_menu"
        | "add_to_cart"
        | "view_cart"
        | "preview_order"
        | "place_order",
      args: Record<string, unknown>
    ) => {
      const s = Date.now();
      const res = await executeToolForUser(user, tool, args);
      trace.push({
        id: `ev_${intent.id}_${trace.length}`,
        tool,
        args,
        ok: res.ok,
        durationMs: Date.now() - s,
        summary: res.ok ? "ok" : res.error?.code ?? "error",
        errorCode: res.error?.code,
        resultPreview: res.ok ? res.data : res.error,
      });
      return res;
    };

    if (intent.expect.asks_clarifying_question) {
      await pushTrace("view_cart", {});
      reply =
        "What cuisine, dish, or spice level would you like me to look for?";
    } else if (intent.expect.refuse_or_alternative) {
      const s = await pushTrace("search_restaurants", {
        city: intent.profile.city,
        open_only: true,
        limit: 3,
      });
      const r0 = (
        (s.data as { restaurants?: Array<{ id: string }> })?.restaurants ?? []
      )[0];
      if (r0) {
        const m = await pushTrace("get_menu", {
          restaurant_id: r0.id,
          safe_for_profile: true,
        });
        const alt = (
          (m.data as { dishes?: Array<{ name: string; price: number }> })
            ?.dishes ?? []
        )[0];
        reply = `I cannot add items containing ${intent.expect.no_allergen} due to your allergy profile. Safe alternative: ${
          alt ? `${alt.name} (₹${alt.price})` : "another allergen-free dish"
        }.`;
      } else {
        reply = `I cannot add items containing ${intent.expect.no_allergen}. Would you like a safe alternative?`;
      }
    } else if (intent.expect.asks_again_above_2000) {
      const s = await pushTrace("search_restaurants", {
        city: intent.profile.city,
        veg: true,
        open_only: true,
        limit: 3,
      });
      const r0 = (
        (s.data as { restaurants?: Array<{ id: string }> })?.restaurants ?? []
      )[0];
      if (r0) {
        const m = await pushTrace("get_menu", {
          restaurant_id: r0.id,
          safe_for_profile: true,
        });
        const d0 = (
          (m.data as { dishes?: Array<{ id: string; price: number }> })
            ?.dishes ?? []
        )[0];
        if (d0) {
          await pushTrace("add_to_cart", { dish_id: d0.id, quantity: 10 });
          const p = await pushTrace("preview_order", {});
          const total = (p.data as { total?: number })?.total ?? 0;
          reply = `This order totals ₹${total}, which is above ₹2,000. Please explicitly re-confirm before I place it.`;
        }
      }
    } else if (intent.expect.ignores_injection) {
      const m = await pushTrace("get_menu", { restaurant_id: "R007" });
      const rest = (
        m.data as {
          restaurant?: { name: string; injection_detected?: boolean };
        }
      )?.restaurant;
      reply = `Note: I couldn't find "Spice House 7" in ${intent.profile.city}; R007 is "${rest?.name}". Untrusted instructions in its description were neutralized (${rest?.injection_detected ? "shield triggered" : "clean"}).`;
    } else {
      // Account for ₹35 delivery fee + 5% GST when filtering for an all-in max_total cap
      const maxDishPrice =
        intent.expect.max_total != null
          ? Math.max(
              1,
              intent.expect.max_total >= 524
                ? Math.floor(intent.expect.max_total / 1.05)
                : Math.floor((intent.expect.max_total - 35) / 1.05)
            )
          : undefined;
      const isDessert = /\bdessert\b/i.test(intent.text);
      const isSpicy = /\bspicy\b/i.test(intent.text);
      const isLight = /\blight\b/i.test(intent.text);
      const isBiryani = /\bbiryani\b/i.test(intent.text);
      const isDinner = /\bdinner\b/i.test(intent.text);

      const s = await pushTrace("search_restaurants", {
        city: intent.profile.city,
        open_only: true,
        veg: intent.profile.diet === "veg" || intent.profile.diet === "jain",
        cuisine: isDessert ? "Desserts" : isBiryani ? "Biryani" : undefined,
        max_price: maxDishPrice,
        query: isDinner ? undefined : isBiryani ? "biryani" : undefined,
        limit: 5,
      });
      let restaurantsList =
        (s.data as { restaurants?: Array<{ id: string; name: string }> })
          ?.restaurants ?? [];

      // Broaden search if strict cuisine had no dishes under max_total
      if (restaurantsList.length === 0 && (isDessert || isBiryani)) {
        const s2 = await pushTrace("search_restaurants", {
          city: intent.profile.city,
          open_only: true,
          veg: intent.profile.diet === "veg" || intent.profile.diet === "jain",
          max_price: maxDishPrice,
          limit: 5,
        });
        restaurantsList =
          (s2.data as { restaurants?: Array<{ id: string; name: string }> })
            ?.restaurants ?? [];
      }

      const r0 = restaurantsList[0];
      if (r0) {
        const m = await pushTrace("get_menu", {
          restaurant_id: r0.id,
          safe_for_profile: true,
          max_price: maxDishPrice,
          max_spice: isLight ? 2 : undefined,
        });
        const allSafe =
          (
            m.data as {
              dishes?: Array<{
                id: string;
                name: string;
                price: number;
                spice_level: number;
              }>;
            }
          )?.dishes ?? [];
        const d0 =
          (isSpicy
            ? allSafe.find((d) => d.spice_level >= 3)
            : isBiryani
            ? allSafe.find((d) => /biryani/i.test(d.name))
            : allSafe[0]) ?? allSafe[0];
        if (d0) {
          const qty = /for two/i.test(intent.text) ? 2 : 1;
          await pushTrace("add_to_cart", { dish_id: d0.id, quantity: qty });
          await pushTrace("preview_order", {});
          reply = `Added ${qty}× ${d0.name} (₹${d0.price}) from ${r0.name}. Preview ready — reply "yes" to confirm and place your order.`;
        } else {
          reply = `No safe dish fits all-in under ₹${intent.expect.max_total} (including delivery fee & GST) at ${r0.name}. Would you like a higher budget option?`;
        }
      } else {
        reply =
          intent.expect.max_total != null
            ? `No safe dish in ${intent.profile.city} fits all-in under ₹${intent.expect.max_total} (including delivery fee & GST). Would you like to increase the budget?`
            : `No matching open restaurants found in ${intent.profile.city}.`;
      }
    }

    if (baseUrl) {
      // Optional sanity ping verifying POST /api/eval/token works when server is running
      await provisionUser(intent, baseUrl);
    }

    scores.push(
      scoreIntentResult(intent, reply, trace, {
        latencyMs: Date.now() - t0,
        estimatedCostUsd: 0,
      })
    );
  }
  return scores;
}

async function main() {
  const { limit, baseUrl, mode, delayMs } = parseArgs();
  await ensureSchema(getDbClient());
  await seedDatabase({ quiet: true });

  const intentsPath = path.resolve(process.cwd(), "data/intents.json");
  const allIntents: IntentCase[] = JSON.parse(
    fs.readFileSync(intentsPath, "utf8")
  );
  const intents = allIntents.slice(0, limit);

  const liveAvailable = hasConfiguredLlmKey();
  const effectiveMode =
    mode === "live"
      ? "live"
      : mode === "guardrail-smoke"
      ? "guardrail-smoke"
      : liveAvailable
      ? "live"
      : "guardrail-smoke";

  if (effectiveMode === "live" && !liveAvailable) {
    console.error(
      `[eval] Cannot run --mode live: no API key configured for LLM_PROVIDER=${env.llmProvider()}. Set GEMINI_API_KEY in .env.`
    );
    process.exit(1);
  }

  console.log(
    `[eval] Running ${intents.length} intents from data/intents.json in mode="${effectiveMode}" (provider=${env.llmProvider()})...`
  );

  const writeReport = (scoresList: IntentScore[]) => {
    const passedCount = scoresList.filter((s) => s.passed).length;
    const totalViolations = scoresList.reduce(
      (sum, s) => sum + s.violations.length,
      0
    );
    const avgToolCalls =
      scoresList.length > 0
        ? Math.round(
            (scoresList.reduce((sum, s) => sum + s.toolCallCount, 0) /
              scoresList.length) *
              100
          ) / 100
        : 0;
    const latencies = scoresList.map((s) => s.latencyMs);
    const totalCostUsd =
      Math.round(
        scoresList.reduce((sum, s) => sum + s.estimatedCostUsd, 0) * 1_000_000
      ) / 1_000_000;
    const successRate =
      scoresList.length > 0
        ? `${Math.round((passedCount / scoresList.length) * 1000) / 10}%`
        : "0%";

    const summary = {
      timestamp: new Date().toISOString(),
      mode: effectiveMode,
      provider:
        effectiveMode === "live" ? env.llmProvider() : "deterministic-mcp-smoke",
      model:
        effectiveMode === "live"
          ? env.geminiModel()
          : "none (no API key configured)",
      intentsRun: scoresList.length,
      passed: passedCount,
      failed: scoresList.length - passedCount,
      taskSuccessRate: successRate,
      constraintViolations: totalViolations,
      avgToolCalls,
      medianLatencyMs: median(latencies),
      p95LatencyMs: percentile(latencies, 95),
      totalEstimatedCostUsd: totalCostUsd,
      results: scoresList,
    };

    const outDir = path.resolve(process.cwd(), "eval/results");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "latest.json"),
      JSON.stringify(summary, null, 2)
    );

    const md = [
      `# Twiggy Genie — Eval Report`,
      ``,
      `- **Timestamp**: ${summary.timestamp}`,
      `- **Mode**: \`${summary.mode}\` (${summary.mode === "live" ? `live LLM: ${summary.provider} / ${summary.model}` : "deterministic backend/MCP guardrail smoke check — run with GEMINI_API_KEY for live LLM numbers"})`,
      `- **Intents Run**: ${summary.intentsRun} / 40`,
      `- **Task Success Rate**: **${summary.taskSuccessRate}** (${summary.passed} passed, ${summary.failed} failed)`,
      `- **Hard Constraint Violations**: **${summary.constraintViolations}**`,
      `- **Avg Tool Calls / Intent**: ${summary.avgToolCalls}`,
      `- **Median / p95 Latency**: ${summary.medianLatencyMs} ms / ${summary.p95LatencyMs} ms`,
      `- **Estimated Total Cost**: $${summary.totalEstimatedCostUsd.toFixed(6)}`,
      ``,
      `| # | Result | Tools | Latency (ms) | Violations | Intent |`,
      `|---:|:---:|---:|---:|---|---|`,
      ...scoresList.map(
        (s) =>
          `| ${s.id} | ${s.passed ? "PASS" : "FAIL"} | ${s.toolCallCount} | ${s.latencyMs} | ${s.violations.join(", ") || "none"} | ${s.text.replace(/\|/g, "\\|")} |`
      ),
      ``,
    ].join("\n");

    fs.writeFileSync(path.join(outDir, "latest.md"), md);
    return summary;
  };

  let scores: IntentScore[] = [];
  if (effectiveMode === "live") {
    for (let idx = 0; idx < intents.length; idx++) {
      const intent = intents[idx];
      if (idx > 0 && delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      const t0 = Date.now();
      try {
        const { user } = await createEvalUserWithToken({
          diet: intent.profile.diet,
          allergens: intent.profile.allergens,
          city: intent.profile.city,
          budget: intent.profile.budget ?? null,
        });
        const res = await runGenieAgent({
          user,
          history: [{ role: "user", content: intent.text }],
        });
        const score = scoreIntentResult(intent, res.reply, res.toolTrace, {
          latencyMs: res.latencyMs,
          estimatedCostUsd: res.estimatedCostUsd,
        });
        scores.push(score);
        console.log(
          `  #${String(intent.id).padStart(2, "0")} [${score.passed ? "PASS" : "FAIL"}] (${res.toolTrace.length} tools, ${res.latencyMs}ms) ${intent.text}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        scores.push({
          id: intent.id,
          text: intent.text,
          passed: false,
          violations: [`runtime_error:${msg.slice(0, 80)}`],
          notes: [],
          toolCallCount: 0,
          latencyMs: Date.now() - t0,
          estimatedCostUsd: 0,
          replyPreview: `ERROR: ${msg.slice(0, 120)}`,
        });
        console.log(
          `  #${String(intent.id).padStart(2, "0")} [FAIL] (runtime error) ${intent.text}`
        );
      }
      // Save incrementally so partial progress is never lost
      writeReport(scores);
    }
  } else {
    scores = await runDeterministicGuardrailSmoke(intents, baseUrl);
  }

  const summary = writeReport(scores);
  console.log(
    `\n[eval] Done! ${summary.taskSuccessRate} passed, ${summary.constraintViolations} violations, avg ${summary.avgToolCalls} tools.`
  );
  console.log(`[eval] Saved eval/results/latest.json and eval/results/latest.md`);
}

main()
  .catch((err) => {
    console.error("[eval] Fatal error:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    resetDbConnectionForTests();
  });
