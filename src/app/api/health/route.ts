import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { ensureSchema, getDb, getDbClient } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { env, hasConfiguredLlmKey } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSchema(getDbClient());
    const db = getDb();
    const [rCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(restaurants);
    const [dCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(dishes);
    return NextResponse.json({
      ok: true,
      service: "twiggy-genie",
      mcp_endpoint: "/mcp",
      restaurants: Number(rCount?.count ?? 0),
      dishes: Number(dCount?.count ?? 0),
      llm_provider: env.llmProvider(),
      llm_configured: hasConfiguredLlmKey(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 500 }
    );
  }
}
