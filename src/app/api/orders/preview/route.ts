import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { previewOrderForUser } from "@/lib/commerce";
import { GuardrailError } from "@/lib/guardrails";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const preview = await previewOrderForUser(user);
    return NextResponse.json(preview);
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
