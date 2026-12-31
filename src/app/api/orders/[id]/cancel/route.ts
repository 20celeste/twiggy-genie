import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { cancelOrderForUser } from "@/lib/commerce";
import { GuardrailError } from "@/lib/guardrails";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  let reason: string | undefined;
  try {
    const body = await request.json();
    if (typeof body?.reason === "string") reason = body.reason;
  } catch {
    // optional body
  }
  try {
    const order = await cancelOrderForUser(user, id, reason);
    return NextResponse.json(order);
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
