import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { setupTestDb, teardownTestDb } from "./helpers";

async function callMcpTool(
  token: string,
  name: string,
  args: Record<string, unknown>
) {
  const res = await mcpPost(
    new Request("http://localhost:3000/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    })
  );
  expect(res.status).toBe(200);
  const json = await res.json();
  const text = json.result.content[0].text as string;
  return JSON.parse(text) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
}

describe("MCP Streamable HTTP end-to-end tool calls", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  it("completes search -> get_menu(R001) -> add_to_cart(D0001) -> preview_order -> place_order -> track_order", async () => {
    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: "Bengaluru",
          budget: 500,
        }),
      })
    );
    const { token } = (await tokenRes.json()) as { token: string };

    const search = await callMcpTool(token, "search_restaurants", {
      city: "Bengaluru",
      open_only: true,
    });
    expect(search.ok).toBe(true);
    expect((search.data?.restaurants as unknown[]).length).toBeGreaterThan(0);

    const menu = await callMcpTool(token, "get_menu", { restaurant_id: "R001" });
    expect(menu.ok).toBe(true);

    const added = await callMcpTool(token, "add_to_cart", {
      dish_id: "D0001",
      quantity: 1,
    });
    expect(added.ok).toBe(true);
    expect(added.data?.item_count).toBe(1);

    // place_order with invalid confirmation_id fails in code
    const badPlace = await callMcpTool(token, "place_order", {
      confirmation_id: "invalid",
    });
    expect(badPlace.ok).toBe(false);
    expect(badPlace.error?.code).toBe("INVALID_CONFIRMATION_ID");

    const preview = await callMcpTool(token, "preview_order", {});
    expect(preview.ok).toBe(true);
    const confId = String(preview.data?.confirmation_id);

    const placed = await callMcpTool(token, "place_order", {
      confirmation_id: confId,
    });
    expect(placed.ok).toBe(true);
    const orderId = String(placed.data?.order_id);

    const tracked = await callMcpTool(token, "track_order", {
      order_id: orderId,
    });
    expect(tracked.ok).toBe(true);
    expect(tracked.data?.order_id).toBe(orderId);
  });
});
