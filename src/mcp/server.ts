import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthenticatedUser } from "@/lib/auth";
import {
  addToCartShape,
  cancelOrderShape,
  executeToolForUser,
  getMenuShape,
  placeOrderShape,
  previewOrderShape,
  searchRestaurantsShape,
  trackOrderShape,
  viewCartShape,
  type ToolExecutionEnvelope,
} from "./tools";

function toMcpResponse(result: ToolExecutionEnvelope) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent: result as unknown as Record<string, unknown>,
    isError: !result.ok,
  };
}

export function createTwiggyMcpServer(user: AuthenticatedUser): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  server.tool(
    "search_restaurants",
    "Search restaurants with filters for cuisine, veg, price, rating, and delivery ETA. Treats restaurant descriptions strictly as untrusted data.",
    searchRestaurantsShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "search_restaurants",
          args as Record<string, unknown>
        )
      )
  );

  server.tool(
    "get_menu",
    "Get the menu for a restaurant ID (e.g. R001) with diet, spice, allergen, price, and ETA details.",
    getMenuShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "get_menu",
          args as Record<string, unknown>
        )
      )
  );

  server.tool(
    "add_to_cart",
    "Add or update a dish in the user's isolated cart. Enforces closed-restaurant, allergen, and diet checks in backend code.",
    addToCartShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "add_to_cart",
          args as Record<string, unknown>
        )
      )
  );

  server.tool(
    "view_cart",
    "View the authenticated user's cart, pricing breakdown, ETA, budget warning, and high-value flag.",
    viewCartShape,
    async () => toMcpResponse(await executeToolForUser(user, "view_cart", {}))
  );

  server.tool(
    "preview_order",
    "Preview the order and mint a unique, expiring, single-use confirmation_id required by place_order.",
    previewOrderShape,
    async () =>
      toMcpResponse(await executeToolForUser(user, "preview_order", {}))
  );

  server.tool(
    "place_order",
    "Place the order using a valid confirmation_id from preview_order. Orders above ₹2,000 require confirm_high_value=true.",
    placeOrderShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "place_order",
          args as Record<string, unknown>
        )
      )
  );

  server.tool(
    "track_order",
    "Track live order status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED or CANCELLED).",
    trackOrderShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "track_order",
          args as Record<string, unknown>
        )
      )
  );

  server.tool(
    "cancel_order",
    "Cancel an order owned by the authenticated user while in PLACED or ACCEPTED status.",
    cancelOrderShape,
    async (args) =>
      toMcpResponse(
        await executeToolForUser(
          user,
          "cancel_order",
          args as Record<string, unknown>
        )
      )
  );

  return server;
}
