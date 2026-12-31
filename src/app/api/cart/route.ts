import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { clearCartForUser, viewCartForUser } from "@/lib/commerce";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cart = await viewCartForUser(user);
  return NextResponse.json(cart);
}

export async function DELETE(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cart = await clearCartForUser(user);
  return NextResponse.json(cart);
}
