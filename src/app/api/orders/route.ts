import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { listOrdersForUser } from "@/lib/commerce";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await resolveRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const orders = await listOrdersForUser(user);
  return NextResponse.json({ orders });
}
