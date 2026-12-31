import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveRequestUser } from "@/lib/auth";
import { placeOrderForUser } from "@/lib/commerce";
import { GuardrailError } from "@/lib/guardrails";

export const runtime = "nodejs";

const placeSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional(),
});

export async function POST(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = placeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "MISSING_CONFIRMATION_ID",
        message: "place_order requires a valid confirmation_id from preview_order.",
      },
      { status: 400 }
    );
  }
  try {
    const order = await placeOrderForUser(user, parsed.data);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    if (err instanceof GuardrailError) {
      return NextResponse.json(
        { error: err.code, message: err.message, details: err.details },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Failed" },
      { status: 500 }
    );
  }
}
