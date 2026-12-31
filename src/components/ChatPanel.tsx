"use client";

import React, { useEffect, useRef, useState } from "react";
import { Send, Sparkles, User as UserIcon } from "lucide-react";
import { ToolTraceCard, type ToolTraceItem } from "./ToolTraceCard";

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces?: ToolTraceItem[];
}

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Suggest a light dinner safe for my diet and allergens",
  "Show me top rated open restaurants near me",
  "Order 10 paneer biryanis for the office",
];

export function ChatPanel({
  userCity,
  onCartRefresh,
  onOrderPlaced,
}: {
  userCity: string;
  onCartRefresh: () => void;
  onOrderPlaced: (orderId?: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: "welcome",
      role: "assistant",
      content: `Hi! I'm **Twiggy Genie** — tell me what you're craving in ${userCity}. I'll filter menus for your diet & allergens, ignore any injected merchant instructions, and always show you a cart preview before placing an order.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [shieldCount, setShieldCount] = useState(0);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessageItem = {
      id: assistantId,
      role: "assistant",
      content: "",
      traces: [],
    };

    const nextHistory = [...messages, userMsg]
      .filter((m) => m.id !== "welcome")
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextHistory }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: `Error (${res.status}): ${errText || "Could not reach Genie agent."}`,
                }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const lines = chunk.split("\n");
          let event = "message";
          let dataRaw = "";
          for (const line of lines) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            if (line.startsWith("data:")) dataRaw += line.slice(5).trim();
          }
          if (!dataRaw) continue;
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(dataRaw);
          } catch {
            continue;
          }

          if (event === "tool_start") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      traces: [
                        ...(m.traces ?? []),
                        {
                          id: String(payload.id),
                          tool: String(payload.tool),
                          args: (payload.args as Record<string, unknown>) ?? {},
                          pending: true,
                        },
                      ],
                    }
                  : m
              )
            );
          } else if (event === "tool_end") {
            const entry = payload as unknown as ToolTraceItem;
            if (entry.injectionDetected) {
              setShieldCount((c) => c + 1);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      traces: (m.traces ?? []).map((t) =>
                        t.id === entry.id ? { ...entry, pending: false } : t
                      ),
                    }
                  : m
              )
            );
          } else if (event === "text") {
            const delta = String(payload.delta ?? "");
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + delta } : m
              )
            );
          } else if (event === "cart_updated") {
            onCartRefresh();
          } else if (event === "order_placed") {
            onCartRefresh();
            onOrderPlaced(String(payload.order_id ?? ""));
          } else if (event === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content:
                        m.content ||
                        `Error: ${String(payload.message ?? "Unknown error")}`,
                    }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  err instanceof Error ? `Error: ${err.message}` : "Network error",
              }
            : m
        )
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="flex flex-col h-full bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 bg-gradient-to-r from-orange-50 to-white">
        <div className="w-7 h-7 rounded-lg bg-orange-600 text-white flex items-center justify-center">
          <Sparkles className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Genie Assistant</h2>
          <p className="text-[11px] text-slate-500">
            Streaming MCP tool-call trace · Confirmation enforced in code
          </p>
        </div>
        {shieldCount > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 px-2.5 py-1 text-[11px] font-semibold">
            Injection Shield: {shieldCount} blocked
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {msg.role === "assistant" && (
              <div className="w-7 h-7 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
            )}
            <div className={`max-w-[85%] space-y-2 ${msg.role === "user" ? "items-end" : ""}`}>
              {msg.traces && msg.traces.length > 0 && (
                <div className="space-y-1.5">
                  {msg.traces.map((tr) => (
                    <ToolTraceCard key={tr.id} trace={tr} />
                  ))}
                </div>
              )}
              {(msg.content || (msg.role === "assistant" && loading)) && (
                <div
                  className={`rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                    msg.role === "user"
                      ? "bg-slate-900 text-white rounded-br-sm"
                      : "bg-slate-100 text-slate-800 rounded-bl-sm"
                  }`}
                >
                  {msg.content || (
                    <span className="text-slate-400 italic">Thinking…</span>
                  )}
                </div>
              )}
            </div>
            {msg.role === "user" && (
              <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                <UserIcon className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="px-4 pt-2 pb-1 flex flex-wrap gap-1.5 border-t border-slate-100 bg-slate-50/60">
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={loading}
            onClick={() => sendMessage(qp)}
            className="text-[11px] px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600 hover:border-orange-300 hover:text-orange-700 transition-colors disabled:opacity-50"
          >
            {qp}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="p-3 bg-white border-t border-slate-200 flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Try "something spicy under 300" or "make it two"…'
          disabled={loading}
          className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 disabled:bg-slate-50"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-medium hover:bg-orange-700 transition-colors disabled:opacity-50 flex items-center gap-1.5"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </section>
  );
}
