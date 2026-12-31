import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUserWithToken } from "@/lib/auth";
import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().positive().optional(),
});

export async function POST(request: Request) {
  const requiredSecret = env.evalProvisionSecret();
  if (requiredSecret) {
    const provided = request.headers.get("x-eval-secret") || "";
    if (provided !== requiredSecret) {
      return NextResponse.json(
        { error: "Invalid x-eval-secret header" },
        { status: 403 }
      );
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  const parsed = evalTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid profile payload",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { token } = await createEvalUserWithToken({
    diet: parsed.data.diet,
    allergens: parsed.data.allergens,
    city: parsed.data.city,
    budget: parsed.data.budget ?? null,
  });

  return NextResponse.json({ token }, { status: 201 });
}
