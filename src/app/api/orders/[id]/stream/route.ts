import { resolveRequestUser } from "@/lib/auth";
import { trackOrderForUser } from "@/lib/commerce";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  const { id } = await context.params;

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      const pollOnce = async (): Promise<boolean> => {
        try {
          const order = await trackOrderForUser(user, id);
          send("order_update", order);
          return order.status === "DELIVERED" || order.status === "CANCELLED";
        } catch (err) {
          send("error", {
            message: err instanceof Error ? err.message : "Order not found",
          });
          return true;
        }
      };

      const doneImmediately = await pollOnce();
      if (doneImmediately) {
        closed = true;
        controller.close();
        return;
      }

      let ticks = 0;
      const interval = setInterval(async () => {
        if (closed) {
          clearInterval(interval);
          return;
        }
        ticks += 1;
        const done = await pollOnce();
        if (done || ticks >= 45) {
          closed = true;
          clearInterval(interval);
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      }, 2000);

      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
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
