import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { searchRestaurantsForUser } from "@/lib/commerce";
import { getCityCentroid } from "@/lib/geo";
import { GuardrailError } from "@/lib/guardrails";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const authUser = await resolveRequestUser(request);

  // Allow public browsing with safe defaults when unauthenticated
  const city = url.searchParams.get("city") || authUser?.city || "Bengaluru";
  const centroid = getCityCentroid(city);
  const effectiveUser = authUser ?? {
    id: "guest",
    email: null,
    name: "Guest",
    diet: "nonveg" as const,
    allergens: [],
    city,
    budget: null,
    lat: centroid.lat,
    lng: centroid.lng,
    deliveryAddress: "",
    isEvalUser: false,
  };

  try {
    const num = (k: string) => {
      const v = url.searchParams.get(k);
      if (v === null || v === "") return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };
    const data = await searchRestaurantsForUser(effectiveUser, {
      query: url.searchParams.get("query") || undefined,
      city,
      cuisine: url.searchParams.get("cuisine") || undefined,
      veg: url.searchParams.get("veg") === "true" || undefined,
      price_band: num("price_band"),
      max_price: num("max_price"),
      min_rating: num("min_rating"),
      max_eta_minutes: num("max_eta_minutes"),
      open_only: url.searchParams.get("open_only") === "true" || undefined,
      limit: num("limit"),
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
