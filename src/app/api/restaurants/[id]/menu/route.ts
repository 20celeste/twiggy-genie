import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { getMenuForUser } from "@/lib/commerce";
import { getCityCentroid } from "@/lib/geo";
import { GuardrailError } from "@/lib/guardrails";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(request.url);
  const authUser = await resolveRequestUser(request);
  const centroid = getCityCentroid(authUser?.city || "Bengaluru");
  const effectiveUser = authUser ?? {
    id: "guest",
    email: null,
    name: "Guest",
    diet: "nonveg" as const,
    allergens: [],
    city: "Bengaluru",
    budget: null,
    lat: centroid.lat,
    lng: centroid.lng,
    deliveryAddress: "",
    isEvalUser: false,
  };

  const num = (k: string) => {
    const v = url.searchParams.get(k);
    if (v === null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  try {
    const data = await getMenuForUser(effectiveUser, {
      restaurant_id: id,
      veg_only: url.searchParams.get("veg_only") === "true" || undefined,
      jain_only: url.searchParams.get("jain_only") === "true" || undefined,
      max_spice: num("max_spice"),
      max_price: num("max_price"),
      safe_for_profile:
        url.searchParams.get("safe_for_profile") === "true" || undefined,
    });
    return NextResponse.json(data);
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
