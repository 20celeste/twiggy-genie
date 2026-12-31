import { z } from "zod";
import { resolveRequestUser } from "@/lib/auth";
import { runGenieAgent } from "@/agent/runner";
import type { LlmMessage } from "@/lib/llm/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .min(1),
});

export async function POST(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return new Response(
      JSON.stringify({
        error: "Unauthorized",
        message: "Please sign in first to chat with Twiggy Genie.",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "Invalid chat messages payload" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const history: LlmMessage[] = parsed.data.messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        await runGenieAgent({
          user,
          history,
          onEvent: (ev) => send(ev.type, ev.payload),
        });
      } catch (err) {
        send("error", {
          message:
            err instanceof Error
              ? err.message
              : "Unexpected error running Genie agent.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
