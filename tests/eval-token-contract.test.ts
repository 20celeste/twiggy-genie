import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { EXACT_MCP_TOOL_NAMES } from "@/mcp/tools";
import { setupTestDb, teardownTestDb } from "./helpers";

describe("Exact automated test contract: POST /api/eval/token -> /mcp", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  it("provisions an isolated Bearer token and lists the exact 8 MCP tools over Streamable HTTP", async () => {
    const tokenReq = new Request("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      }),
    });
    const tokenRes = await evalTokenPost(tokenReq);
    expect(tokenRes.status).toBe(201);
    const { token } = (await tokenRes.json()) as { token: string };
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(20);

    // Unauthenticated /mcp must return 401
    const unauthRes = await mcpPost(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      })
    );
    expect(unauthRes.status).toBe(401);

    // Authenticated tools/list over Streamable HTTP
    const listRes = await mcpPost(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      })
    );
    expect(listRes.status).toBe(200);
    const payload = await listRes.json();
    const names = (payload.result.tools as Array<{ name: string }>).map(
      (t) => t.name
    );
    expect([...names].sort()).toEqual([...EXACT_MCP_TOOL_NAMES].sort());
  });
});
