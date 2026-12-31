import { NextResponse } from "next/server";
import { z } from "zod";
import {
  issueApiToken,
  resolveRequestUser,
  updateUserProfile,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().min(1).optional(),
  budget: z.number().positive().nullable().optional(),
  deliveryAddress: z.string().min(4).max(200).optional(),
});

export async function PATCH(request: Request) {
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
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const updated = await updateUserProfile(user.id, parsed.data);
  return NextResponse.json({ user: updated });
}

// Create a fresh personal MCP Bearer token for the authenticated web user
export async function POST(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = await issueApiToken(user.id, "mcp-connect");
  return NextResponse.json({ token }, { status: 201 });
}
