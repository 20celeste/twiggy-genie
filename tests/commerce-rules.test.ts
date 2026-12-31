import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, orders } from "@/db/schema";
import { createEvalUserWithToken } from "@/lib/auth";
import {
  addToCartForUser,
  cancelOrderForUser,
  getMenuForUser,
  placeOrderForUser,
  previewOrderForUser,
  searchRestaurantsForUser,
  trackOrderForUser,
} from "@/lib/commerce";
import { setupTestDb, teardownTestDb } from "./helpers";

describe("Commerce API rules, filters, ETA, closed restaurants, lifecycle", () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(() => {
    teardownTestDb();
  });

  it("preserves exact IDs R001 and D0001 and returns ETA breakdown", async () => {
    const { user } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const menu = await getMenuForUser(user, { restaurant_id: "R001" });
    expect(menu.restaurant.id).toBe("R001");
    expect(menu.dishes.length).toBe(25);
    const d0001 = menu.dishes.find((d) => d.id === "D0001");
    expect(d0001).toBeDefined();
    expect(d0001?.name).toBe("Mysore Masala Dosa");
    expect(d0001?.eta_minutes).toBeGreaterThanOrEqual(d0001!.prep_minutes + 5);
  });

  it("supports cuisine, veg, rating, price, and max_eta filters", async () => {
    const { user } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const res = await searchRestaurantsForUser(user, {
      city: "Bengaluru",
      cuisine: "South Indian",
      veg: true,
      min_rating: 3.5,
      max_eta_minutes: 60,
      open_only: true,
    });
    expect(res.restaurants.length).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.city).toBe("Bengaluru");
      expect(r.is_open).toBe(true);
      expect(r.rating).toBeGreaterThanOrEqual(3.5);
      expect(r.eta_minutes).toBeLessThanOrEqual(60);
      expect(r.safe_dish_count).toBeGreaterThan(0);
    }
  });

  it("blocks orders from closed restaurants (is_open: false)", async () => {
    const db = getDb();
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, "R013"))
      .limit(1);

    const { user } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    await expect(
      addToCartForUser(user, { dish_id: closedDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("progresses order lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED and enforces cancel rules", async () => {
    const { user } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    await addToCartForUser(user, { dish_id: "D0001", quantity: 1 });
    const preview = await previewOrderForUser(user);
    const placed = await placeOrderForUser(user, {
      confirmation_id: preview.confirmation_id,
    });
    expect(placed.status).toBe("PLACED");

    // Cancel succeeds immediately in PLACED state
    const cancelled = await cancelOrderForUser(user, placed.order_id, "changed mind");
    expect(cancelled.status).toBe("CANCELLED");

    // Place a second order and rewind placedAt to verify full simulator progression
    await addToCartForUser(user, { dish_id: "D0001", quantity: 1 });
    const prev2 = await previewOrderForUser(user);
    const placed2 = await placeOrderForUser(user, {
      confirmation_id: prev2.confirmation_id,
    });

    const db = getDb();
    await db
      .update(orders)
      .set({ placedAt: Date.now() - 10_000 })
      .where(eq(orders.id, placed2.order_id));

    const delivered = await trackOrderForUser(user, placed2.order_id);
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.progress_percent).toBe(100);

    // Cannot cancel once delivered
    await expect(
      cancelOrderForUser(user, placed2.order_id)
    ).rejects.toMatchObject({ code: "CANNOT_CANCEL_ORDER" });
  });
});
